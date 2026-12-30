"""Lo que se sube y se cruza en los sitios grandes (`quarry.py`, `radar_base.py`): escaleras, pasarelas, barandas, techos de
chapa livianos, contenedores y máquinas viejas. Todo lo que se pisa trae sus escalones de choque de menos de 0,40 m.

Casi todo es de pocas caras: lo que da detalle es la textura compartida.
"""
import math

from mathutils import Matrix, Vector, noise

from common_site import BOTH, FAR, NEAR, UV, lerp
from parts_loader import loft, patch, worn
from parts_rock import lathe, surf

RUST, PAINT, RUBBER, GLASS, WOOD = "metal_rust", "metal_painted", "timber_dark", "glass_dirty", "planks_weathered"
BLACK, IRON, DULL = (0.34, 0.34, 0.34), (0.62, 0.57, 0.53), (0.80, 0.75, 0.70)
RISE = 0.345


def bar(s, a, b, wide, high=None, mat=RUST, tint=None, lods=BOTH, step=9.0):
    """Viga sin subdividir: `Site.beam` parte cada metro y en lo largo se va en triángulos."""
    a, b = Vector(a), Vector(b)
    d = b - a
    z = d.normalized()
    ref = Vector((0, 1, 0)) if abs(z.y) < 0.95 else Vector((1, 0, 0))
    x = ref.cross(z).normalized()
    s.stack.append(s.M.copy())
    s.M = s.M @ (Matrix.Translation((a + b) / 2) @ Matrix((x, z.cross(x), z)).transposed().to_4x4())
    s.box((0, 0, 0), (wide, high or wide, d.length), mat, tint or s.tint(0.10, 0.85), lods, step=step)
    s.pop()


def slab(s, c, size, mat, tint=None, lods=BOTH, solid=True, step=3.0, skip=()):
    s.box(c, size, mat, tint, lods, solid, step, skip)


def leg(s, x, z, y0, y1, w=0.2, mat=RUST, tint=None, foot=True):
    """Columna con su zapata."""
    s.box((x, (y0 + y1) / 2, z), (w, y1 - y0, w), mat, tint or s.tint(0.08, 0.85), BOTH, step=4.0)
    if foot:
        s.box((x, y0 + 0.08, z), (w + 0.34, 0.36, w + 0.34), "concrete_worn", s.tint(0.08, 0.85), BOTH, step=9)
    s.solid((x, (y0 + y1) / 2, z), (w, y1 - y0, w))


def along(a, b):
    """Rumbo en el piso, giro que lo pone en +X, y largo."""
    d = Vector((b[0] - a[0], 0, b[2] - a[2]))
    return d.normalized(), math.atan2(-d.z, d.x), d.length


def rails(s, pts, high=1.0, every=1.7, solid=True, mat=RUST, tint=IRON, lods=BOTH):
    """Baranda por los puntos `(x, y, z)`: puede subir. Tramos de choque que siguen la pendiente."""
    for a, b in zip(pts, pts[1:]):
        a, b = Vector(a), Vector(b)
        d, yaw, L = along(a, b)
        n = max(1, round(L / every))
        up = Vector((0, high, 0))
        for i in range(n + 1):
            p = a.lerp(b, i / n)
            s.tube(p, p + up, 0.026, sides=4, mat=mat, tint=tint, caps=False, lods=lods)
        for k in (1.0, 0.5):
            s.tube(a + up * k, b + up * k, 0.024, sides=4, mat=mat, tint=tint, caps=False, lods=lods if k == 1.0 else NEAR)
        if solid:
            m = max(1, math.ceil(abs(b.y - a.y) / 0.5))
            for i in range(m):
                p = a.lerp(b, (i + 0.5) / m)
                s.solid((p.x, p.y + high / 2, p.z), (L / m, high, 0.07), yaw, open=True)


def flight(s, a, b, wide=1.25, sides=(1, 1), mat=RUST, tint=None, massive=False, stringers=True, solid_rails=True):
    """Escalera derecha: `a` = medio de donde arranca, `b` = medio del borde donde termina. `massive` = de hormigón, llena."""
    a, b = Vector(a), Vector(b)
    d, yaw, L = along(a, b)
    n = math.ceil((b.y - a.y) / RISE - 1e-6)
    rise, run = (b.y - a.y) / n, L / n
    side = Vector((-d.z, 0, d.x))
    turn = math.atan2(-d.x, -d.z)
    tone = tint or s.tint(0.06, 0.8)
    for i in range(n):
        c = a + d * run * (i + 0.5)
        top = a.y + rise * (i + 1)
        if massive:
            s.push(c.x, 0, c.z, turn)
            s.box((0, (top + a.y - 0.3) / 2, 0), (wide, top - a.y + 0.3, run + 0.02), mat, s.tint(0.06, 0.85), BOTH, True, 3.0, ("-y",))
            s.pop()
            continue
        s.push(c.x, top, c.z, turn)
        s.box((0, -0.03, 0), (wide, 0.06, run * 0.94), mat, [v * s.rng.uniform(0.88, 1.08) for v in tone], NEAR, step=9)
        s.solid((0, -0.08, 0), (wide, 0.16, run + 0.02))
        s.pop()
    if not massive:
        # De lejos, un plano inclinado.
        q = [a + side * wide / 2 * e for e in (-1, 1)] + [b + side * wide / 2 * e for e in (1, -1)]
        for way in (1, -1):
            s.poly([p + Vector((0, 0.02 * way, 0)) for p in q], Vector((0, way, 0)) - d * 0.8 * way, [(0, 0), (wide * UV, 0), (wide * UV, L * UV), (0, L * UV)], mat, tone, FAR)
        if stringers:
            for e in (-1, 1):
                o = side * e * (wide / 2 + 0.03)
                bar(s, a + o + Vector((0, 0.02, 0)), b + o - Vector((0, 0.10, 0)), 0.05, 0.24, RUST)
    for e, on in zip((-1, 1), sides):
        if on:
            o = side * e * (wide / 2 + 0.03)
            rails(s, [a + o + Vector((0, rise * 0.6, 0)), b + o], solid=solid_rails)
    return n


def catwalk(s, a, b, wide=1.3, sides=(1, 1), mat=WOOD, tint=None, solid_rails=True, beams=0.2):
    """Pasarela derecha entre `a` y `b` (el medio de sus puntas), llana o en subida suave."""
    a, b = Vector(a), Vector(b)
    d, yaw, L = along(a, b)
    side = Vector((-d.z, 0, d.x))
    bar(s, a - Vector((0, 0.035, 0)), b - Vector((0, 0.035, 0)), wide, 0.07, mat, tint, step=2.5)
    for e in (-1, 1):
        o = side * e * (wide / 2 - 0.06)
        bar(s, a + o - Vector((0, 0.07 + beams / 2, 0)), b + o - Vector((0, 0.07 + beams / 2, 0)), 0.09, beams, RUST)
    n = max(1, math.ceil(abs(b.y - a.y) / 0.3))
    for i in range(n):
        c = a.lerp(b, (i + 0.5) / n)
        s.solid((c.x, c.y - 0.12, c.z), (L / n + 0.03, 0.24, wide), yaw)
    for e, on in zip((-1, 1), sides):
        if on:
            o = side * e * (wide / 2 - 0.03)
            rails(s, [a + o, b + o], solid=solid_rails)


def deck(s, x0, x1, z0, z1, y, mat=RUST, tint=None, thick=0.10, beams=True, step=2.5):
    """Piso alto de chapa o tablas, con dos vigas abajo. `y` = donde se pisa."""
    c, size = ((x0 + x1) / 2, y - thick / 2, (z0 + z1) / 2), (x1 - x0, thick, z1 - z0)
    s.box(c, size, mat, tint, BOTH, step=step)
    s.solid((c[0], y - 0.1, c[2]), (size[0], 0.2, size[2]))
    if beams:
        for z in (z0 + 0.1, z1 - 0.1):
            bar(s, (x0, y - thick - 0.09, z), (x1, y - thick - 0.09, z), 0.10, 0.18)


def tin_roof(s, o, run, down, mats=("corrugated_rust", "corrugated_grey"), strip=1.75, missing=0.0, base=0.95, solid=True):
    """Faldón de tiras de chapa planas, vistas de los dos lados. `o` = una punta de arriba, `run` la recorre, `down` baja."""
    o, run, down = Vector(o), Vector(run), Vector(down)
    n = max(1, round(run.length / strip))
    up = run.cross(down).normalized()
    up = up if up.y > 0 else -up
    for i in range(n):
        if s.rng.random() < missing:
            continue
        p = o + run * (i / n) + up * (0.015 * (i % 2)) + down.normalized() * s.rng.uniform(-0.04, 0.06)
        mat, tint = mats[0] if s.rng.random() < 0.6 else mats[-1], s.tint(0.14, base)
        s.plane(p, run / n * 1.02, down, mat, tint, step=3.0, normal=up)
        s.plane(p - up * 0.03, run / n * 1.02, down, mat, [c * 0.7 for c in tint], step=3.0, normal=-up)
        for q, w in ((p, -down), (p + down, down)):
            s.poly([q, q + run / n, q + run / n - up * 0.03, q - up * 0.03], w, [(0, 0), (1, 0), (1, 0.02), (0, 0.02)], RUST, tint, NEAR)
    if solid and abs(run.x * down.z - run.z * down.x) > 0.1:
        m = max(1, math.ceil(abs(down.y) / 0.5))
        for i in range(m):
            c = o + run / 2 + down * ((i + 0.5) / m)
            flat = Vector((down.x, 0, down.z)).length
            s.solid((c.x, c.y - 0.06, c.z), (run.length, 0.16, flat / m + 0.05), math.atan2(-run.z, run.x))


def tyre(s, x, y, z, r, w, hub=(0.72, 0.52, 0.18), sides=22, lying=False):
    """Rueda de camión, con llanta honda. El eje va en X y la cara buena hacia el lado de `x`."""
    out = 1 if x >= 0 else -1
    s.push(x, y, z, 0.0, 0.0, 0.0 if lying else -out * math.pi / 2)
    h = w / 2
    lathe(s, [(r * 0.55, -h), (r * 0.9, -h), (r, -h * 0.7), (r, h * 0.7), (r * 0.9, h), (r * 0.55, h)], RUBBER, sides, BLACK, smooth=False)
    if hub:
        lathe(s, [(r * 0.56, h * 0.9), (r * 0.5, h * 0.35), (r * 0.2, h * 0.3), (r * 0.18, h * 0.8), (0.01, h * 0.8)], PAINT, sides // 2, hub, smooth=False)
        lathe(s, [(0.01, -h * 0.5), (r * 0.56, -h * 0.9)], RUST, sides // 2, IRON, smooth=False)
    else:
        lathe(s, [(r * 0.55, h), (r * 0.55, -h)], RUBBER, sides, (0.2, 0.2, 0.2), smooth=False)
    s.pop()


def heap(s, x, z, r, h, tint=(0.9, 0.9, 0.88), long=1.0, yaw=0.0, mat="gravel_ballast"):
    """Montón de grava, redondo o alargado (`long`); sus choques son cajas escalonadas que se trepan a medias."""
    seed = s.rng.uniform(0, 90)

    def shape(a, t):
        q = r * t * (1 + 0.16 * noise.noise((math.cos(a) * 1.4 + seed, math.sin(a) * 1.4, seed)))
        y = h * (1 - t) ** 1.05 - 0.1 + 0.10 * h * noise.noise((math.cos(a) * q * 0.7 + seed, math.sin(a) * q * 0.7, seed)) * min(1, 3 * t)
        return (math.cos(a) * q * long, y if t < 0.999 else -0.25, math.sin(a) * q)
    s.push(x, 0, z, yaw)
    for lod, n, m in ((0, 26, 7), (1, 11, 3)):
        surf(s, shape, [2 * math.pi * i / n for i in range(n + 1)], [k / m for k in range(m + 1)], mat,
             lambda a, t, p: [c * (0.88 + 0.3 * noise.noise(Vector(p) * 0.5)) for c in tint], (lod,), lambda a, t, p: (p.x * UV, p.z * UV + p.y * 0.2))
    k = max(2, math.ceil(h / 0.42))
    for i in range(k):
        t = (i + 0.5) / k
        w = r * (1 - t) * 1.45
        s.solid((0, h * t * 0.5 - 0.1, 0), (w * long, h * t + 0.05, w))
    s.pop()


def container(s, x, z, yaw, tint, y=0.0, open_end=True, swing=1.9):
    """Contenedor de 6 m: abierto se entra por -Z."""
    W, H, L, T = 2.44, 2.59, 6.06, 0.07
    s.push(x, y, z, yaw)
    dark = [c * 0.75 for c in tint]
    s.box((0, 0.08, 0), (W, 0.16, L), RUST, dark, BOTH, True, 3.0)
    s.box((0, H - 0.05, 0), (W, 0.1, L), "corrugated_grey", tint, BOTH, True, 3.0)
    for e in (-1, 1):
        s.box((e * (W / 2 - T / 2), H / 2, 0), (T, H - 0.12, L - 0.1), "corrugated_grey", tint, BOTH, step=3.0)
        s.solid((e * (W / 2 - T / 2), H / 2, 0), (T + 0.03, H, L))
        for z0 in (-L / 2 + 0.06, L / 2 - 0.06):
            s.box((e * (W / 2 - 0.05), H / 2, z0), (0.13, H, 0.13), PAINT, dark, BOTH, step=9)
    s.box((0, H / 2, L / 2 - T / 2), (W - 0.1, H - 0.12, T), "corrugated_grey", tint, BOTH, step=3.0)
    s.solid((0, H / 2, L / 2 - T / 2), (W, H, T + 0.03))
    for e in (-1, 1):
        s.push(e * (W / 2 - 0.05), 0, -L / 2 - 0.02, (math.pi if e > 0 else 0) + (e * swing if open_end else 0))
        s.box((0.58, H / 2, 0), (1.14, H - 0.24, 0.05), "corrugated_grey", tint, BOTH, step=3.0)
        for q in (0.35, 0.8):
            s.tube((q, 0.2, -0.05 * e), (q, H - 0.25, -0.05 * e), 0.02, sides=4, mat=RUST, caps=False, lods=NEAR)
        s.solid((0.58, H / 2, 0), (1.14, H - 0.24, 0.08))
        s.pop()
    s.pop()


def spool(s, x, z, y=0.0, r=0.8, w=0.8, yaw=0.0):
    """Carretel de cable, parado como mesa."""
    s.push(x, y, z, yaw)
    for q in (0.03, w - 0.03):
        s.tube((0, q - 0.03, 0), (0, q + 0.03, 0), r, sides=16, mat=WOOD, tint=s.tint(0.1, 0.7))
    s.tube((0, 0.05, 0), (0, w - 0.05, 0), r * 0.62, sides=14, mat=RUBBER, tint=(0.25, 0.25, 0.25), caps=False)
    s.pop()
    s.solid((x, y + w / 2, z), (r * 1.6, w, r * 1.6), yaw)


def pipes(s, x, z, yaw, r=0.32, long=5.0, rows=(4, 3, 2), mat="concrete_worn", tint=(0.8, 0.8, 0.78)):
    """Caños apilados, huecos, calzados con dos tablones."""
    s.push(x, 0, z, yaw)
    for k, n in enumerate(rows):
        for i in range(n):
            c = Vector(((i - (n - 1) / 2) * 2 * r, r + k * r * 1.74 + 0.06, s.rng.uniform(-0.25, 0.25)))
            h = Vector((0, 0, long / 2))
            t = [v * s.rng.uniform(0.85, 1.05) for v in tint]
            s.tube(c - h, c + h, r, sides=12, mat=mat, tint=t, caps=False)
            for e in (-1, 1):
                ring = [Vector((math.cos(a) * r, math.sin(a) * r, 0)) for a in [2 * math.pi * j / 12 for j in range(13)]]
                for p, q in zip(ring, ring[1:]):
                    s.poly([c + h * e + p, c + h * e + q, c + h * e + q * 0.82, c + h * e + p * 0.82], (0, 0, e), [(0, 0), (.1, 0), (.1, .03), (0, .03)], mat, t, NEAR)
            s.tube(c + h * 0.99, c - h * 0.99, r * 0.82, sides=8, mat=mat, tint=[v * 0.12 for v in t], caps=True, lods=NEAR)
    for k in range(len(rows)):
        s.solid((0, r + k * r * 1.74, 0), (rows[k] * 2 * r - 0.1, 2 * r + 0.06, long))
    s.pop()


def lattice(s, a, b, wide, high=None, mid=None, bays=None, r=0.05, mat=RUST, tint=IRON, up=(0, 1, 0)):
    """Pluma o mástil reticulado de `a` a `b`: cuatro cordones y diagonales. `mid` = ancho en el medio si se afina en las puntas."""
    a, b = Vector(a), Vector(b)
    z = (b - a).normalized()
    x = Vector(up).cross(z)
    x = x.normalized() if x.length > 1e-3 else Vector((1, 0, 0))
    y = z.cross(x)
    high = high or wide
    bays = bays or max(3, round((b - a).length / (wide * 1.4)))
    grow = lambda t: 1.0 if mid is None else lerp(wide, mid, min(1.0, 4 * min(t, 1 - t))) / wide

    def at(i, k):
        t = k / bays
        g = grow(t)
        return a.lerp(b, t) + x * (wide / 2 * g * (1 if i in (0, 3) else -1)) + y * (high / 2 * g * (1 if i < 2 else -1))
    for i in range(4):
        for k in range(bays):
            bar(s, at(i, k), at(i, k + 1), r * 2, None, mat, tint)
            j = (i + 1) % 4
            s.tube(at(i if k % 2 else j, k), at(j if k % 2 else i, k + 1), r * 0.6, sides=4, mat=mat, tint=tint, caps=False, lods=BOTH if i % 2 else NEAR)
        s.tube(at(i, 0), at((i + 1) % 4, 0), r, sides=4, mat=mat, tint=tint, caps=False)
        s.tube(at(i, bays), at((i + 1) % 4, bays), r, sides=4, mat=mat, tint=tint, caps=False)
    return at


def wire(s, a, b, sag=0.0, r=0.016, parts=6, tint=(0.2, 0.2, 0.2), lods=BOTH):
    a, b = Vector(a), Vector(b)
    n = parts if sag else 1
    pts = [a.lerp(b, i / n) - Vector((0, sag * 4 * (i / n) * (1 - i / n), 0)) for i in range(n + 1)]
    for p, q in zip(pts, pts[1:]):
        s.tube(p, q, r, sides=3, mat=RUBBER, tint=tint, caps=False, lods=lods)


def sandbags(s, x, z, yaw, long=2.4, rows=4, y=0.0, tint=(0.62, 0.58, 0.44)):
    """Parapeto de bolsas de arena trabadas."""
    s.push(x, y, z, yaw)
    n = max(1, round(long / 0.55))
    for k in range(rows):
        for i in range(n - k % 2):
            cx = (i - (n - 1 - k % 2) / 2) * long / n
            t = [v * s.rng.uniform(0.82, 1.08) for v in tint]
            half = [(-0.17, 0.0), (0.17, 0.0), (0.21, 0.09), (0.14, 0.185), (-0.14, 0.185), (-0.21, 0.09)]
            off, base = s.rng.uniform(-0.025, 0.025), k * 0.18
            ring = lambda w, h: [(p * w + off, base + 0.09 + (q - 0.09) * h) for p, q in half]
            loft(s, [(cx - 0.29, ring(0.6, 0.45)), (cx - 0.17, ring(1.0, 1.0)), (cx + 0.17, ring(1.0, 1.0)), (cx + 0.29, ring(0.6, 0.45))], "canvas_worn", t, NEAR)
    s.box((0, rows * 0.09, 0), (0.24, rows * 0.18 - 0.06, long - 0.1), "canvas_worn", [v * 0.5 for v in tint], NEAR, step=9)
    s.box((0, rows * 0.09, 0), (0.42, rows * 0.18, long), "canvas_worn", tint, FAR, step=9)
    s.solid((0, rows * 0.09, 0), (0.42, rows * 0.18, long))
    s.pop()


# ------------------------------------------------------------------------------------------------ camión de cantera


def haul_truck(s, color=(0.80, 0.56, 0.16)):
    """Volcador gigante: ruedas de 2,8 m, escalera cruzada adelante, plataforma, cabina y tolva a la que se entra. Mide unos
    6 x 5,6 x 11 m, con la trompa hacia -Z y el origen en el piso."""
    tone, dirty = worn(color, 0.4), worn([c * 0.55 for c in color], 0.4)
    for x in (-2.15, 2.15):
        tyre(s, x, 1.36, -2.9, 1.38, 0.95)
        tyre(s, x * 1.09, 1.36, 2.4, 1.38, 0.8)
        tyre(s, x * 0.62, 1.36, 2.4, 1.38, 0.8, None)
        s.solid((x, 1.36, -2.9), (0.95, 2.6, 2.5))
        s.solid((x * 0.87, 1.36, 2.4), (1.9, 2.6, 2.5))
    s.box((0, 1.6, 0.1), (1.7, 0.9, 9.0), RUST, IRON, BOTH, True, 3.0)
    s.tube((-2.3, 1.36, 2.4), (2.3, 1.36, 2.4), 0.45, sides=10, mat=RUST, tint=IRON)
    # Paragolpes, radiador y faros.
    s.box((0, 1.05, -5.0), (5.4, 0.95, 0.5), PAINT, color, BOTH, True, 1.5)
    s.box((0, 2.2, -4.3), (2.9, 1.5, 1.3), PAINT, [c * 0.85 for c in color], BOTH, True, 1.5)
    s.box((0, 2.2, -4.97), (2.3, 1.2, 0.05), RUBBER, (0.2, 0.2, 0.2), BOTH, step=9)
    for i in range(6):
        s.box((0, 1.72 + i * 0.19, -5.01), (2.3, 0.05, 0.05), RUST, IRON, NEAR, step=9)
    for x in (-2.2, 2.2):
        s.box((x, 1.18, -5.27), (0.6, 0.3, 0.05), GLASS, (1, 1, 1), NEAR, step=9)
        s.box((x, 1.18, -5.255), (0.7, 0.4, 0.05), RUST, IRON, NEAR, step=9)
    # Plataforma sobre las ruedas de adelante.
    s.box((0, 2.98, -3.75), (5.6, 0.16, 2.9), PAINT, [c * 0.7 for c in color], BOTH, step=1.5)
    s.solid((0, 2.96, -3.75), (5.6, 0.2, 2.9))
    # Escalera cruzada por delante del paragolpes, y su descanso.
    flight(s, (2.75, 0.0, -5.98), (-1.45, 3.06, -5.98), 1.35, (0, 1))
    s.box((-2.1, 3.01, -5.92), (1.35, 0.1, 1.5), RUST, IRON, BOTH, step=9)
    s.solid((-2.1, 2.96, -5.92), (1.35, 0.2, 1.5))
    rails(s, [(-1.45, 3.06, -6.66), (-2.75, 3.06, -6.66), (-2.75, 3.06, -2.35)])
    rails(s, [(-1.4, 3.06, -5.18), (2.75, 3.06, -5.18), (2.75, 3.06, -4.3)])
    # Cabina, a un lado; del otro, el tablero del motor.
    s.box((1.45, 3.5, -3.5), (1.9, 0.9, 1.7), PAINT, color, BOTH, step=0.9)
    s.box((1.45, 5.02, -3.5), (2.2, 0.14, 2.0), PAINT, [c * 0.8 for c in color], BOTH, step=9)
    for dx, dz in ((-0.9, -0.8), (0.9, -0.8), (0.9, 0.8), (-0.9, 0.8)):
        bar(s, (1.45 + dx, 3.9, -3.5 + dz), (1.45 + dx, 5.0, -3.5 + dz), 0.1, None, PAINT, color)
    for a, b, out in (((-0.9, -0.8), (0.9, -0.8), (0, 0, -1)), ((0.9, -0.8), (0.9, 0.8), (1, 0, 0)), ((0.9, 0.8), (-0.9, 0.8), (0, 0, 1)), ((-0.9, 0.8), (-0.9, -0.8), (-1, 0, 0))):
        q = [(1.45 + a[0], 3.95, -3.5 + a[1]), (1.45 + b[0], 3.95, -3.5 + b[1]), (1.45 + b[0], 4.95, -3.5 + b[1]), (1.45 + a[0], 4.95, -3.5 + a[1])]
        s.poly(q, out, [(p[0] * UV + p[2] * UV, p[1] * UV) for p in q], GLASS, (1, 1, 1))
    s.box((1.45, 4.1, -3.2), (0.6, 0.9, 0.6), RUBBER, (0.3, 0.28, 0.26), NEAR, step=9)
    s.solid((1.45, 3.5, -3.5), (1.95, 0.95, 1.75))
    s.solid((1.45, 4.46, -3.5), (1.95, 0.98, 1.75), open=True)
    s.solid((1.45, 5.02, -3.5), (2.2, 0.16, 2.0))
    s.box((-0.45, 3.5, -4.55), (0.8, 0.9, 0.6), PAINT, (0.45, 0.48, 0.42), BOTH, True, 9)
    # Tolva: piso, costados y cola levantada. Del lado de la cabina el frente sube; del otro está vencido y se pasa.
    F = 3.1
    s.box((0, F - 0.15, 1.6), (5.0, 0.3, 7.4), RUST, DULL, BOTH, True, 1.8)
    for e in (-1, 1):
        outer, inner = Vector((e * 2.95, 0, 0)), Vector((e * 2.45, 0, 0))
        for p0, p1, y0, y1, out, mat, tn in ((outer, inner, 5.1, F - 0.3, e, PAINT, tone), (outer - Vector((e * 0.12, 0, 0)), inner - Vector((e * 0.12, 0, 0)), 5.1, F, -e, RUST, DULL)):
            patch(s, p0 + Vector((0, y0, -2.1)), p0 + Vector((0, y0, 5.6)), p1 + Vector((0, y1, 5.3)), p1 + Vector((0, y1, -2.1)), (out, 0.1 * out * e, 0), mat, tn, step=1.6)
        s.box((e * 2.92, 5.12, 1.75), (0.34, 0.16, 7.8), PAINT, color, BOTH, step=3)
        for i in range(5):
            z = -1.7 + i * 1.65
            bar(s, (e * 3.02, 5.05, z), (e * 2.55, F - 0.2, z), 0.16, 0.12, PAINT, color)
        s.solid((e * 2.75, 4.1, 1.7), (0.5, 2.2, 7.7))
    patch(s, (-2.5, F, 4.9), (2.5, F, 4.9), (2.7, 4.35, 5.9), (-2.7, 4.35, 5.9), (0, 1, -1), RUST, DULL, step=1.6)
    patch(s, (-2.5, F - 0.3, 4.95), (2.5, F - 0.3, 4.95), (2.7, 4.3, 6.02), (-2.7, 4.3, 6.02), (0, -1, 1), PAINT, dirty, step=1.6)
    s.solid((0, 3.7, 5.5), (5.2, 1.2, 1.0))
    s.box((1.35, 4.35, -2.2), (3.0, 2.5, 0.16), RUST, DULL, BOTH, True, 1.6)
    s.box((1.35, 5.62, -2.6), (3.2, 0.12, 1.2), PAINT, color, BOTH, step=3)
    s.solid((1.35, 5.62, -2.6), (3.2, 0.14, 1.2))
    s.box((-1.45, 3.45, -2.2), (2.6, 0.70, 0.16), RUST, DULL, BOTH, True, 1.6)
    # Un cajón para pasar por encima del frente vencido, y la carga que quedó adentro.
    s.box((-1.3, 3.24, -2.62), (1.0, 0.36, 0.55), WOOD, (0.7, 0.66, 0.6), BOTH, True, 9)
    s.box((-1.3, 3.24, -1.80), (1.1, 0.34, 0.6), "rock_quarry", (0.85, 0.84, 0.8), BOTH, True, 9)

    def load(u, v):
        x, z = u * 2.3, 3.6 + v * 1.7
        return (x, F - 0.05 + 0.95 * max(0.0, 1 - v * v * 0.9 + 0.35 * v) * (1 - 0.35 * u * u) * (0.9 + 0.5 * noise.noise((x * 0.9, z * 0.9, 2.0))) * min(1.0, (v + 1.0) * 1.6), z)
    for lod, m in ((0, 9), (1, 4)):
        ts = [-1 + 2 * i / m for i in range(m + 1)]
        surf(s, load, ts, ts, "rock_quarry", (0.85, 0.84, 0.8), (lod,), lambda u, v, p: (p.x * UV, p.z * UV), flip=True, smooth=False)
    s.solid((0, F + 0.35, 3.9), (4.6, 0.8, 2.2))
    for x in (-0.9, 0.9):
        s.tube((x, 1.8, 0.2), (x, F - 0.2, 1.2), 0.17, 0.12, sides=8, mat=RUST, tint=IRON)


# ------------------------------------------------------------------------------------------------ excavadora de cable


BOOM_TIP = (0.0, 18.3, -23.4)


def dragline(s, color=(0.62, 0.30, 0.20)):
    """Excavadora de cable: orugas, casa de máquinas con dos tambores y una pluma de 26 m que se sube caminando hasta la punta.
    La pluma mira a -Z; el origen, en el piso y en el eje de giro."""
    tone = worn(color, 0.25)
    for e in (-1, 1):
        x = e * 2.4
        s.box((x, 0.76, 0.6), (1.1, 1.1, 5.4), RUST, (0.5, 0.46, 0.43), BOTH, step=2.5)
        for z in (-2.1, 3.3):
            s.tube((x - 0.62, 0.76, z), (x + 0.62, 0.76, z), 0.76, sides=14, mat=RUST, tint=(0.55, 0.5, 0.47))
        for y in (0.02, 1.5):
            s.box((x, y + (0.02 if y < 1 else 0), 0.6), (1.3, 0.09, 5.4), RUST, (0.45, 0.42, 0.40), BOTH, step=3)
        for i in range(12):
            s.box((x, 1.56, -1.95 + i * 0.464), (1.34, 0.07, 0.16), RUST, IRON, NEAR, step=9)
        s.solid((x, 0.78, 0.6), (1.35, 1.56, 6.9))
    s.box((0, 0.9, 0.6), (3.6, 0.7, 3.0), RUST, IRON, BOTH, True, 2.0)
    s.tube((0, 1.2, 0.6), (0, 1.86, 0.6), 1.9, sides=20, mat=RUST, tint=IRON)
    s.solid((0, 1.5, 0.6), (3.0, 0.7, 3.0))
    Y = 2.1
    s.box((0, Y - 0.13, 1.2), (6.8, 0.26, 8.8), RUST, (0.72, 0.66, 0.6), BOTH, step=2.0)
    s.solid((0, Y - 0.13, 1.2), (6.8, 0.26, 8.8))
    # Escalera y pasillo del costado.
    s.box((-4.05, Y - 0.06, -1.3), (1.4, 0.12, 3.8), RUST, IRON, BOTH, step=9)
    s.solid((-4.05, Y - 0.1, -1.3), (1.4, 0.2, 3.8))
    flight(s, (-4.05, 0, 3.4), (-4.05, Y, 0.6), 1.2, (1, 1))
    rails(s, [(-4.7, Y, 0.6), (-4.7, Y, -3.15), (-0.8, Y, -3.15)])
    rails(s, [(0.8, Y, -3.15), (1.5, Y, -3.15)])
    # Casa de máquinas.
    H = 5.5
    s.sheet_wall((-3.1, -1.0), (3.1, -1.0), Y, H, holes=[(0.5, Y, 1.7, Y + 2.15), (3.0, Y + 1.0, 4.4, Y + 2.0)], out=1, rust=0.8)
    s.sheet_wall((-3.1, 5.4), (3.1, 5.4), Y, H, holes=[(1.8, Y + 1.2, 4.4, Y + 2.4)], out=-1, rust=0.8)
    s.sheet_wall((-3.1, -1.0), (-3.1, 5.4), Y, H, holes=[(2.6, Y + 1.1, 4.0, Y + 2.1)], out=-1, rust=0.8)
    s.sheet_wall((3.1, -1.0), (3.1, 5.4), Y, H, holes=[(2.6, Y + 1.1, 4.0, Y + 2.1)], out=1, rust=0.8)
    s.box((0, H + 0.05, 2.2), (6.6, 0.1, 6.8), "corrugated_rust", (0.8, 0.76, 0.72), BOTH, step=2.5)
    s.solid((0, H + 0.02, 2.2), (6.6, 0.16, 6.8))
    for x in (-0.95, 1.55):
        s.tube((x - 1.0, Y + 1.0, 1.6), (x + 1.0, Y + 1.0, 1.6), 0.62, sides=16, mat=RUBBER, tint=(0.4, 0.38, 0.36))
        for q in (x - 1.02, x + 1.02):
            s.tube((q - 0.05, Y + 1.0, 1.6), (q + 0.05, Y + 1.0, 1.6), 0.95, sides=18, mat=RUST, tint=IRON)
    s.solid((0.3, Y + 0.95, 1.6), (4.8, 1.9, 1.6))
    s.box((0.6, Y + 0.75, 4.0), (3.2, 1.5, 1.5), PAINT, (0.42, 0.48, 0.42), BOTH, True, 1.2)
    s.tube((0.6, Y + 1.5, 4.0), (0.6, H + 1.6, 4.0), 0.12, sides=8, mat=RUST)
    # Cabina del que maneja.
    s.box((2.4, Y + 0.45, -2.1), (1.8, 0.9, 1.9), PAINT, color, BOTH, step=1.0)
    s.box((2.4, Y + 2.25, -2.1), (2.0, 0.12, 2.1), PAINT, [c * 0.8 for c in color], BOTH, step=9)
    for a, b, out in (((1.5, -3.05), (3.3, -3.05), (0, 0, -1)), ((3.3, -3.05), (3.3, -1.15), (1, 0, 0)), ((1.5, -1.15), (1.5, -3.05), (-1, 0, 0))):
        q = [(a[0], Y + 0.9, a[1]), (b[0], Y + 0.9, b[1]), (b[0], Y + 2.2, b[1]), (a[0], Y + 2.2, a[1])]
        s.poly(q, out, [((p[0] + p[2]) * UV, p[1] * UV) for p in q], GLASS, (1, 1, 1))
        bar(s, q[0], q[3], 0.09, None, PAINT, color)
    s.solid((2.4, Y + 0.45, -2.1), (1.8, 0.9, 1.9))
    s.solid((2.4, Y + 1.55, -2.1), (1.8, 1.3, 1.9), open=True)
    s.solid((2.4, Y + 2.25, -2.1), (2.0, 0.14, 2.1))
    # Caballete y tensores.
    top = [Vector((e * 0.8, 11.0, 3.4)) for e in (-1, 1)]
    for e, t in zip((-1, 1), top):
        for z in (-0.6, 5.0):
            bar(s, (e * 2.7, H, z), t, 0.18, None, RUST, IRON)
        bar(s, (e * 2.05, H + 2.1, 0.75), (e * 2.05, H + 2.1, 4.4), 0.1, None, RUST, IRON)
    bar(s, top[0], top[1], 0.22, None, RUST, IRON)
    s.tube((-0.6, 11.0, 3.4), (0.6, 11.0, 3.4), 0.42, sides=14, mat=RUST, tint=IRON)
    # Pluma: reticulado por debajo y pasarela con escalones por arriba.
    a, b = Vector((0, Y, -3.3)), Vector(BOOM_TIP)
    d = (b - a).normalized()
    under = Vector((0, d.z, -d.y)).normalized()
    under = under if under.y < 0 else -under
    lattice(s, a + under * 0.75, b + under * 0.75, 1.3, 1.1, None, 14, 0.065, RUST, IRON)
    flight(s, a, b, 1.15, (1, 1), stringers=False, tint=(0.7, 0.64, 0.58))
    tx, ty, tz = BOOM_TIP
    s.box((0, ty - 0.06, tz - 1.35), (2.7, 0.12, 2.7), RUST, IRON, BOTH, step=2.0)
    s.solid((0, ty - 0.12, tz - 1.35), (2.7, 0.24, 2.7))
    rails(s, [(-0.62, ty, tz - 0.05), (-1.3, ty, tz - 0.05), (-1.3, ty, tz - 2.65), (1.3, ty, tz - 2.65), (1.3, ty, tz - 0.05), (0.62, ty, tz - 0.05)])
    for e in (-1, 1):
        s.tube((e * 1.42, ty + 0.1, tz - 1.4), (e * 1.62, ty + 0.1, tz - 1.4), 0.85, sides=16, mat=RUST, tint=IRON)
        wire(s, top[(e + 1) // 2], (e * 1.35, ty + 0.9, tz - 0.6), r=0.03)
        wire(s, (e * 1.52, ty + 0.1, tz - 2.25), (e * 0.5, 2.6, tz - 2.6), r=0.024)
    # Balde caído, con su cadena.
    s.push(0, 0, tz - 2.8, 0.5, 0.0, 0.0)
    steel = worn((0.62, 0.56, 0.5), 0.3)
    for w, k, way, m, t in ((1.3, 0.0, 1, RUST, steel), (1.2, 0.09, -1, RUST, (0.5, 0.46, 0.42))):
        ring = lambda y: [Vector((-w, y, -1.4)), Vector((w, y, -1.4)), Vector((w * 0.9, y, 1.1)), Vector((-w * 0.9, y, 1.1))]
        lo, hi = ring(0.05 + k), ring(1.45)
        for i in (1, 2, 3):
            j = (i + 1) % 4
            patch(s, lo[i], lo[j], hi[j], hi[i], Vector(((lo[i].x + lo[j].x) * way, 0, (lo[i].z + lo[j].z) * way)), m, t, step=1.0)
        patch(s, *lo, (0, -1 if way > 0 else 1, 0), m, t, step=1.0)
    for i in range(5):
        x = -1.1 + i * 0.55
        loft(s, [(-1.35, [(x - .1, .03), (x + .1, .03), (x + .1, .2), (x - .1, .2)]), (-1.85, [(x - .05, .02), (x + .05, .02), (x + .05, .07), (x - .05, .07)])], RUST, IRON)
    for e in (-1, 1):
        bar(s, (e * 1.25, 1.45, 0.4), (e * 0.5, 2.6, 0.2), 0.07, None, RUST, IRON)
        s.solid((e * 1.2, 0.72, -0.15), (0.2, 1.45, 2.5))
    bar(s, (-0.55, 2.6, 0.2), (0.55, 2.6, 0.2), 0.14, None, RUST, IRON)
    s.solid((0, 0.72, 1.05), (2.5, 1.45, 0.2))
    s.solid((0, 0.08, -0.15), (2.4, 0.16, 2.6))
    s.pop()


def derrick(s, high=15.0, reach=13.0, yaw=0.0, lift=0.55):
    """Grúa de cantera: mástil con vientos y una pluma con un bloque colgado. `yaw` = para dónde mira la pluma."""
    s.box((0, 0.2, 0), (2.2, 0.6, 2.2), "concrete_worn", (0.8, 0.8, 0.76), BOTH, True, 9)
    lattice(s, (0, 0.5, 0), (0, high, 0), 0.8, 0.8, None, 9, 0.05, RUST, IRON, (0, 0, 1))
    s.solid((0, 1.9, 0), (0.85, 3.0, 0.85), open=True)
    s.tube((0, high, 0), (0, high + 0.8, 0), 0.16, sides=8, mat=RUST)
    s.push(yaw=yaw)
    tip = Vector((0, 1.4 + reach * math.sin(lift) * 1.35, -reach))
    lattice(s, (0, 1.4, -0.5), tip, 0.5, 0.5, 0.8, 9, 0.045, RUST, IRON)
    wire(s, (0, high + 0.6, 0), tip, r=0.025)
    s.tube(tip + Vector((-0.12, 0, 0)), tip + Vector((0.12, 0, 0)), 0.35, sides=12, mat=RUST, tint=IRON)
    hook = Vector((0, 4.4, -reach - 0.35))
    wire(s, tip + Vector((0, 0, -0.35)), hook, r=0.02)
    for x in (-0.7, 0.7):
        wire(s, hook, (x, 2.9, hook.z), r=0.018)
    s.push(0, 2.2, hook.z, 0.3)
    s.box((0, 0, 0), (1.9, 1.3, 1.1), "rock_quarry", (0.95, 0.93, 0.88), BOTH, step=1.0)
    s.solid((0, 0, 0), (1.9, 1.3, 1.1))
    s.pop()
    s.pop()
    s.push(1.9, 0, 1.2, 0.4)
    s.box((0, 0.35, 0), (1.5, 0.7, 1.1), PAINT, (0.42, 0.48, 0.42), BOTH, True, 9)
    s.tube((-0.5, 0.95, 0), (0.5, 0.95, 0), 0.35, sides=12, mat=RUBBER, tint=(0.4, 0.38, 0.36))
    s.pop()


def drill_rig(s, color=(0.72, 0.48, 0.16)):
    """Perforadora sobre orugas, con el mástil parado."""
    for e in (-1, 1):
        s.box((e * 0.95, 0.38, 0), (0.45, 0.76, 2.9), RUST, (0.5, 0.46, 0.43), BOTH, True, 9)
    s.box((0, 0.95, 0.5), (1.9, 0.9, 2.0), PAINT, color, BOTH, True, 1.2)
    s.box((0.5, 1.75, 0.9), (0.8, 0.8, 0.9), PAINT, [c * 0.8 for c in color], BOTH, True, 9)
    lattice(s, (0, 0.3, -1.5), (0, 7.4, -1.7), 0.5, 0.5, None, 7, 0.04, RUST, IRON, (0, 0, 1))
    s.solid((0, 1.6, -1.55), (0.6, 2.8, 0.6), open=True)
    s.tube((0, 0.0, -1.2), (0, 7.0, -1.35), 0.06, sides=6, mat=RUST, tint=IRON)
    for e in (-1, 1):
        bar(s, (e * 0.7, 1.3, -0.4), (e * 0.2, 4.0, -1.5), 0.09, None, RUST, IRON)


# ------------------------------------------------------------------------------------------------ base militar


OLIVE, OLIVE_DARK = (0.40, 0.45, 0.32), (0.28, 0.32, 0.23)


def masonry(s, a, b, y0, y1, holes=(), thick=0.24, mat="concrete_worn", tint=(0.86, 0.86, 0.83), step=2.4, solid=True):
    """Pared lisa de `a` a `b` (x, z), con sus huecos (desde, abajo, hasta, arriba). Mucho más liviana que `Base.wall`."""
    a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
    L = (b - a).length
    d = (b - a) / L
    s.push(a.x, 0, a.z, math.atan2(-d.z, d.x))
    x, parts = 0.0, []
    for h in sorted(holes):
        parts += [(x, y0, h[0], y1), (h[0], y0, h[2], h[1]), (h[0], h[3], h[2], y1)]
        x = h[2]
    parts.append((x, y0, L, y1))
    for x0, lo, x1, hi in parts:
        if x1 - x0 > 0.03 and hi - lo > 0.03:
            s.box(((x0 + x1) / 2, (lo + hi) / 2, 0), (x1 - x0, hi - lo, thick), mat, [v * s.rng.uniform(0.95, 1.04) for v in tint], BOTH, step=step)
    if solid:
        s.wall_boxes(Vector((0, 0, 0)), Vector((1, 0, 0)), L, y0, y1, holes, thick)
    s.pop()


def octagon_ring(w, y0, y1, cut=0.32):
    c = min(w, (y1 - y0) / 2) * cut * 1.6
    return [(-w + c, y0), (w - c, y0), (w, y0 + c), (w, y1 - c), (w - c, y1), (-w + c, y1), (-w, y1 - c), (-w, y0 + c)]


def pierced(s, a, b, y0, y1, holes, thick):
    """Choque de una pared con huecos uno encima de otro, que `Site.wall_boxes` no sabe hacer."""
    a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
    L = (b - a).length
    d = (b - a) / L
    cuts = sorted({0.0, L, *[x for h in holes for x in (h[0], h[2])]})
    for x0, x1 in zip(cuts, cuts[1:]):
        y = y0
        for h in sorted([h for h in holes if h[0] < (x0 + x1) / 2 < h[2]], key=lambda h: h[1]) + [(0, y1, 0, y1)]:
            if h[1] - y > 0.02:
                c = a + d * ((x0 + x1) / 2)
                s.solid((c.x, (y + h[1]) / 2, c.z), (x1 - x0, h[1] - y, thick), math.atan2(-d.z, d.x))
            y = h[3]


def helicopter(s):
    """Helicóptero a medio desarmar: sin cola ni puertas, con la cabina abierta de lado a lado. La trompa mira a -Z y el piso de
    la cabina queda a 0,80 m."""
    tone = worn(OLIVE, 0.2)
    F, R0 = 0.80, 2.95
    loft(s, [(-1.45, octagon_ring(1.22, 0.55, 3.15)), (-2.5, octagon_ring(1.12, 0.62, 2.62)), (-3.3, octagon_ring(0.82, 0.75, 1.75)), (-3.65, octagon_ring(0.4, 0.95, 1.4))], PAINT, tone)
    for e in (-1, 1):
        # Parabrisas y vidrios de costado, apoyados sobre la chapa.
        q = [(e * 0.05, 2.62, -2.56), (e * 0.62, 2.62, -2.56), (e * 0.44, 1.78, -3.36), (e * 0.05, 1.78, -3.36)]
        s.poly([(x, y + 0.03, z - 0.03) for x, y, z in q], (0, 1, -1), [(x * UV, y * UV) for x, y, _ in q], GLASS, (1, 1, 1))
        q = [(e * 1.25, 1.75, -1.6), (e * 1.17, 1.55, -2.45), (e * 1.17, 2.15, -2.45), (e * 1.25, 2.55, -1.6)]
        s.poly(q, (e, 0, -0.1), [(z * UV, y * UV) for _, y, z in q], GLASS, (1, 1, 1))
        # Parantes de las puertas y patines.
        for z in (-1.42, 1.58):
            bar(s, (e * 1.16, F, z), (e * 1.16, R0, z), 0.12, None, PAINT, OLIVE)
        s.tube((e * 1.3, 0.13, -2.4), (e * 1.3, 0.13, 2.0), 0.055, sides=6, mat=RUST, tint=IRON)
        s.tube((e * 1.3, 0.13, -2.4), (e * 1.3, 0.38, -2.8), 0.055, sides=6, mat=RUST, tint=IRON)
        for z in (-1.3, 1.2):
            bar(s, (e * 1.3, 0.13, z), (e * 0.8, 0.62, z), 0.07, None, RUST, IRON)
    s.box((0, F - 0.17, 0.08), (2.44, 0.34, 3.1), PAINT, OLIVE, BOTH, step=1.5)
    s.box((0, F + 0.006, 0.08), (2.2, 0.012, 3.0), RUST, DULL, NEAR, step=9)
    s.box((0, R0 + 0.12, 0.1), (2.5, 0.24, 3.3), PAINT, OLIVE, BOTH, step=1.5)
    loft(s, [(1.6, octagon_ring(1.22, 0.55, 3.15)), (2.6, octagon_ring(0.95, 0.85, 3.05)), (3.5, octagon_ring(0.46, 1.6, 2.7))], PAINT, tone)
    # Cubierta del motor abierta y el eje del rotor, con dos palas de las cuatro.
    s.box((0, R0 + 0.55, 0.7), (1.2, 0.62, 1.9), PAINT, OLIVE_DARK, BOTH, step=9)
    for e in (-1, 1):
        s.tube((e * 0.42, R0 + 0.62, 1.5), (e * 0.55, R0 + 0.7, 2.1), 0.17, 0.2, sides=10, mat=RUST)
    s.tube((0, R0 + 0.3, -0.2), (0, R0 + 1.15, -0.2), 0.1, sides=8, mat=RUST)
    s.tube((0, R0 + 1.0, -0.2), (0, R0 + 1.2, -0.2), 0.3, sides=10, mat=RUST, tint=IRON)
    for e in (-1, 1):
        bar(s, (0, R0 + 1.1, -0.2 + e * 0.25), (0.25, R0 + 0.78, -0.2 + e * 5.0), 0.34, 0.05, PAINT, (0.32, 0.33, 0.31))
    # Butacas, tablero y cajón para subir.
    for x in (-0.6, 0.6):
        s.box((x, F + 0.22, -1.12), (0.5, 0.42, 0.5), "canvas_worn", (0.4, 0.42, 0.34), BOTH, step=9)
        s.box((x, F + 0.72, -0.9), (0.48, 0.72, 0.1), "canvas_worn", (0.4, 0.42, 0.34), BOTH, step=9)
        s.solid((x, F + 0.5, -1.08), (0.5, 1.0, 0.56))
    s.solid((0, F - 0.3, 0.08), (2.44, 0.6, 3.1))
    s.solid((0, R0 + 0.4, 0.2), (2.4, 0.8, 3.4))
    s.solid((0, 1.125, -2.45), (2.2, 1.05, 2.0))
    s.solid((0, 2.15, -2.45), (2.2, 1.0, 2.0), open=True)
    s.solid((0, 2.85, -1.95), (2.2, 0.4, 1.0))
    s.solid((0, 1.85, 2.5), (2.0, 2.5, 1.8))
    for e in (-1, 1):
        s.box((e * 1.68, 0.20, 0.1), (0.62, 0.40, 1.2), WOOD, (0.62, 0.58, 0.46), BOTH, True, 9)


def army_truck(s, tarp=True):
    """Camión militar: cabina, caja con arcos y lona rota; se puede subir a la caja por atrás. La trompa mira a -Z."""
    tone = worn(OLIVE, 0.35)
    for z in (-2.35, 1.1, 2.35):
        for x in (-0.98, 0.98):
            tyre(s, x, 0.52, z, 0.53, 0.34, OLIVE_DARK, 14)
    s.box((0, 0.78, 0.2), (0.9, 0.22, 6.2), RUST, (0.4, 0.38, 0.36), BOTH, step=9)
    loft(s, [(-3.3, octagon_ring(0.72, 0.75, 1.62, 0.2)), (-2.1, octagon_ring(0.85, 0.75, 1.8, 0.2))], PAINT, tone)
    s.box((0, 1.15, -3.33), (1.1, 0.6, 0.05), RUBBER, (0.2, 0.2, 0.2), NEAR, step=9)
    s.box((0, 0.72, -3.5), (2.3, 0.24, 0.16), RUST, IRON, BOTH, step=9)
    for e in (-1, 1):
        s.tube((e * 0.85, 1.25, -3.2), (e * 0.85, 1.25, -3.36), 0.15, sides=10, mat=RUST, tint=DULL)
        s.box((e * 0.96, 1.2, -2.35), (0.42, 0.08, 1.4), PAINT, OLIVE, BOTH, step=9)
    s.box((0, 1.35, -1.45), (2.1, 0.95, 1.35), PAINT, OLIVE, BOTH, step=1.2)
    s.box((0, 2.62, -1.42), (2.15, 0.09, 1.45), PAINT, OLIVE_DARK, BOTH, step=9)
    for x in (-1.0, 1.0):
        for z in (-2.08, -0.8):
            bar(s, (x, 1.8, z), (x, 2.6, z), 0.09, None, PAINT, OLIVE)
        q = [(x, 1.85, -2.05), (x, 1.85, -0.82), (x, 2.56, -0.82), (x, 2.56, -2.05)]
        s.poly(q, (x, 0, 0), [(p[2] * UV, p[1] * UV) for p in q], GLASS, (1, 1, 1))
    q = [(-0.98, 1.85, -2.1), (0.98, 1.85, -2.1), (0.98, 2.56, -2.1), (-0.98, 2.56, -2.1)]
    s.poly(q, (0, 0, -1), [(p[0] * UV, p[1] * UV) for p in q], GLASS, (1, 1, 1))
    s.solid((0, 1.14, -2.08), (2.2, 1.38, 2.66))
    s.solid((0, 2.20, -1.45), (2.1, 0.74, 1.4), open=True)
    s.solid((0, 2.63, -1.42), (2.15, 0.12, 1.45))
    s.box((0, 1.12, 1.4), (2.3, 0.14, 4.0), WOOD, (0.6, 0.56, 0.46), BOTH, step=2)
    s.solid((0, 0.7, 1.4), (2.3, 0.98, 4.0))
    for e in (-1, 1):
        s.box((e * 1.12, 1.5, 1.4), (0.07, 0.62, 4.0), PAINT, OLIVE, BOTH, step=2)
        s.solid((e * 1.12, 1.5, 1.4), (0.1, 0.62, 4.0))
    s.box((0, 1.5, -0.57), (2.3, 0.62, 0.07), PAINT, OLIVE, BOTH, step=9)
    s.solid((0, 1.5, -0.57), (2.3, 0.62, 0.1))
    prof = [(-1.12, 1.8), (-1.05, 2.55), (-0.55, 2.95), (0.55, 2.95), (1.05, 2.55), (1.12, 1.8)]
    for z in (-0.5, 0.45, 1.4, 2.35, 3.3):
        for (x0, y0), (x1, y1) in zip(prof, prof[1:]):
            bar(s, (x0, y0, z), (x1, y1, z), 0.05, None, RUST, IRON, NEAR)
    if tarp:
        for i, (z0, z1) in enumerate(((-0.5, 0.45), (0.45, 1.4), (1.4, 2.35), (2.35, 3.3))):
            for k, ((x0, y0), (x1, y1)) in enumerate(zip(prof, prof[1:])):
                if (i, k) in ((3, 0), (2, 0), (3, 1)):
                    continue
                n = Vector((-(y1 - y0), x1 - x0, 0))
                q = [Vector((x0, y0, z0)), Vector((x1, y1, z0)), Vector((x1, y1, z1)), Vector((x0, y0, z1))]
                for way in (1, -1):
                    s.poly([p + n.normalized() * 0.03 * way for p in q], n * way, [(0, 0), (0.5, 0), (0.5, 0.5), (0, 0.5)], "canvas_worn", [c * (1 if way > 0 else 0.6) for c in (0.42, 0.46, 0.33)])
    s.solid((0, 2.9, 1.0), (1.6, 0.12, 3.0))
    s.box((0, 0.42, 3.75), (1.0, 0.5, 0.5), WOOD, (0.6, 0.56, 0.46), BOTH, True, 9)


def booth(s, tint=(0.82, 0.82, 0.78)):
    """Garita de 1,9 m de lado, con la puerta hacia +Z y vidrio en los otros tres."""
    W = 0.95
    s.box((0, 0.02, 0), (2.2, 0.2, 2.2), "concrete_worn", (0.75, 0.75, 0.72), BOTH, True, 9, ("-y",))
    masonry(s, (-W, -W), (W, -W), 0.1, 2.35, [(0.3, 1.1, 1.6, 1.95)], 0.12, "concrete_worn", tint)
    masonry(s, (-W, -W), (-W, W), 0.1, 2.35, [(0.4, 1.1, 1.5, 1.95)], 0.12, "concrete_worn", tint)
    masonry(s, (W, -W), (W, W), 0.1, 2.35, [(0.4, 1.1, 1.5, 1.95)], 0.12, "concrete_worn", tint)
    masonry(s, (-W, W), (W, W), 0.1, 2.35, [(0.42, 0.1, 1.48, 2.15)], 0.12, "concrete_worn", tint)
    s.box((0, 2.43, 0), (2.5, 0.16, 2.5), "concrete_mossy", (0.85, 0.85, 0.82), BOTH, True, 9)
    for q in (([-0.65, -W], [0.65, -W]), ([-W, -0.55], [-W, 0.55]), ([W, -0.55], [W, 0.55])):
        s.window(q[0], q[1], 1.1, 1.95, 2, 1, 0.5, RUST)
