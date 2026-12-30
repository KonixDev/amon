"""Piezas de `shipwreck.py`, `fishing_cove.py` y `plane_crash.py`: choque de cosas inclinadas, cabos, redes, lonas, cajones,
botes, contenedores, troncos y tierra amontonada."""
import math

from mathutils import Vector, noise

from common_site import BOTH, FAR, NEAR, UV, Buffer, Site, lerp
from parts_rock import fbm, surf

RUST, PAINT, PLANKS, TIMBER, CANVAS, BARK = "metal_rust", "metal_painted", "planks_weathered", "timber_dark", "canvas_worn", "bark_log"
ROPE, STEEL, IRON = (0.72, 0.64, 0.48), (0.78, 0.74, 0.70), (0.50, 0.46, 0.44)


def clamp(v, a=0.0, b=1.0):
    return max(a, min(b, v))


def smooth(t):
    t = clamp(t)
    return t * t * (3 - 2 * t)


def coast(s):
    """La sombra horneada cuenta con la playa que baja al mar, no con un piso parejo que taparía muelle y casco."""
    def bake():
        near = Buffer()
        for z0, y0, z1, y1 in ((-90, 0, 4, 0), (4, 0, 10, -1.2), (10, -1.2, 90, -8)):
            base = len(near.v)
            near.v += [(-90, y0 - 0.02, z0), (90, y0 - 0.02, z0), (90, y1 - 0.02, z1), (-90, y1 - 0.02, z1)]
            near.n += [(0, 1, 0)] * 4
            near.c += [(1, 1, 1)] * 4
            near.f.append((base, base + 3, base + 2, base + 1))
            near.m.append(0)
        s.chunks["playa"] = (near, Buffer())
        Site.bake(s, ground=False)
        del s.chunks["playa"]
    s.bake = bake


# --- choque ------------------------------------------------------------------------------------------------------------
def cells(s, lo, hi, parts=(1, 1, 1), yaw=0.0):
    """Caja de choque de `lo` a `hi` partida en cajitas derechas: en un marco inclinado quedan en escalones."""
    size = [(b - a) / n for a, b, n in zip(lo, hi, parts)]
    for i in range(parts[0]):
        for j in range(parts[1]):
            for k in range(parts[2]):
                s.solid([a + d * (q + 0.5) for a, d, q in zip(lo, size, (i, j, k))], size, yaw)


def settle(s, at, yaw=0.0, grade=0):
    """Lugar de botín en un piso inclinado: se apoya en lo más alto del choque que tiene debajo. Va después de las cajas del piso."""
    p, turn = s.M @ Vector(at), s.yaw() + yaw
    best = None
    for u, v in ((0, 0), (-0.45, -0.3), (0.45, -0.3), (-0.45, 0.3), (0.45, 0.3)):
        x, z = p.x + u * math.cos(turn) + v * math.sin(turn), p.z + v * math.cos(turn) - u * math.sin(turn)
        for bx, by, bz, hx, hy, hz, a in s.boxes:
            dx, dz = x - bx, z - bz
            inside = abs(dx * math.cos(a) - dz * math.sin(a)) <= hx and abs(dx * math.sin(a) + dz * math.cos(a)) <= hz
            if inside and by + hy <= p.y + 0.35 and (best is None or by + hy > best):
                best = by + hy
    s.spots.append([p.x, p.y if best is None else best, p.z, turn, grade])


def treads(s, a, b, width, rise=0.36, mat=PLANKS, tint=None, rail=0, solid=True, thick=0.05, sides=TIMBER, deep=0.0):
    """Escalera empinada de `a` a `b` (el pie y el borde de arriba, sobre el eje x o z del marco): un escalón de choque por peldaño.
    `rail` = de qué lado va el pasamanos (-1, 1; 2 = los dos)."""
    a, b = Vector(a), Vector(b)
    n = max(1, math.ceil((b.y - a.y) / rise - 1e-6))
    along = Vector((b.x - a.x, 0, b.z - a.z))
    run = along.length / max(1, n - 1)
    d = along.normalized()
    side = Vector((d.z, 0, -d.x))
    yaw = math.atan2(d.x, d.z)
    for k in range(1, n):
        p = a + d * (run * (k - 0.5)) + Vector((0, (b.y - a.y) * k / n, 0))
        s.push(p.x, p.y, p.z, yaw)
        s.box((0, -thick / 2, 0), (width - 0.06, thick, run + 0.05), mat, tint or s.tint(0.12), BOTH, step=9)
        s.pop()
        if solid:
            low = deep if deep else 0.16
            s.solid((p.x, p.y - low / 2, p.z), (width, low, run + 0.04), yaw)
    for e in (-1, 1):
        o = side * (e * width / 2)
        s.beam(a + o + Vector((0, 0.02, 0)), b + o - Vector((0, 0.05, 0)), 0.05, 0.22, sides, lods=BOTH)
        if rail in (e, 2):
            up = Vector((0, 0.95, 0))
            s.beam(a + o + up, b + o + up, 0.05, 0.05, sides, lods=NEAR)
            for t in (0.02, 0.5, 0.98):
                q = a.lerp(b, t) + o
                s.beam(q, q + up, 0.045, 0.045, sides, lods=NEAR)


def railing(s, points, high=1.0, r=0.022, gap=1.3, mat=PAINT, tint=(0.82, 0.80, 0.74), solid=True, bars=2, lods=BOTH):
    """Baranda de caño por `points`, con un choque bajo y fino por tramo."""
    for a, b in zip(points, points[1:]):
        a, b = Vector(a), Vector(b)
        d = b - a
        n = max(1, round(d.length / gap))
        for i in range(n + 1):
            q = a + d * (i / n)
            s.tube(q, q + Vector((0, high, 0)), r, sides=6, mat=mat, tint=tint, caps=False, lods=NEAR)
        for k in range(bars):
            y = high * (k + 1) / bars
            s.tube(a + Vector((0, y, 0)), b + Vector((0, y, 0)), r, sides=6, mat=mat, tint=tint, caps=False, lods=lods if k == bars - 1 else NEAR)
        if solid:
            m = (a + b) / 2
            n = max(1, round(d.length / 1.9)) if abs((s.M.to_3x3() @ d.normalized()).y) > 0.1 else 1
            for i in range(n):
                q = a + d * ((i + 0.5) / n)
                s.solid((q.x, m.y + high / 2 if n == 1 else q.y + high / 2, q.z), (0.08, high, d.length / n + 0.04), math.atan2(d.x, d.z), open=True)


# --- cabos, redes y lonas -------------------------------------------------------------------------------------------------
def cable(s, a, b, sag=0.0, r=0.012, n=8, mat=RUST, tint=IRON, sides=4, lods=NEAR):
    """Cabo entre dos puntos, colgando `sag` en el medio."""
    a, b = Vector(a), Vector(b)
    n = n if sag else 1
    prev = a
    for i in range(1, n + 1):
        t = i / n
        q = a.lerp(b, t) - Vector((0, sag * 4 * t * (1 - t), 0))
        s.tube(prev, q, r, sides=sides, mat=mat, tint=tint, caps=False, lods=lods)
        prev = q


def rope(s, a, b, sag=0.0, r=0.018, n=8, tint=ROPE):
    cable(s, a, b, sag, r, n, CANVAS, tint, 5)


def chain(s, path, link=0.17, r=0.016, tint=(0.62, 0.55, 0.5)):
    """Cadena por una línea quebrada: eslabones cruzados."""
    points = [Vector(p) for p in path]
    left, k = 0.0, 0
    for a, b in zip(points, points[1:]):
        d = b - a
        z = d.normalized()
        x = z.orthogonal().normalized()
        y = z.cross(x)
        t = left
        while t < d.length:
            c, w = a + z * t, x if k % 2 else y
            ring = [c + z * (link * 0.62 * math.cos(q)) + w * (link * 0.36 * math.sin(q)) for q in [math.pi * i / 3 for i in range(6)]]
            for p, q in zip(ring, ring[1:] + ring[:1]):
                s.tube(p, q, r, sides=4, mat=RUST, tint=tint, caps=False, lods=NEAR)
            t += link * 0.95
            k += 1
        left = t - d.length


def net(s, fn, nu, nv, r=0.006, tint=(0.42, 0.52, 0.46), rim=0.014, gone=0.0):
    """Red que sigue `fn(u, v)`: hilos cruzados en rombo y relinga en el borde. De lejos no se ve: solo LOD0."""
    P = [[Vector(fn(i / nu, k / nv)) for k in range(nv + 1)] for i in range(nu + 1)]
    for i in range(nu):
        for k in range(nv):
            for a, b in ((P[i][k], P[i + 1][k + 1]), (P[i + 1][k], P[i][k + 1])):
                if s.rng.random() >= gone:
                    s.tube(a, b, r, sides=3, mat=CANVAS, tint=tint, caps=False, lods=NEAR)
    for i in range(nu):
        s.tube(P[i][0], P[i + 1][0], rim, sides=4, mat=CANVAS, tint=ROPE, caps=False, lods=NEAR)
    for k in range(nv):
        for i in (0, nu):
            s.tube(P[i][k], P[i][k + 1], rim, sides=4, mat=CANVAS, tint=ROPE, caps=False, lods=NEAR)


def cloth(s, fn, nu, nv, tint=(0.8, 0.8, 0.8), mat=CANVAS, lods=BOTH, keep=None, scale=2.0):
    """Tela que sigue `fn(u, v)`, u y v de 0 a 1: se ve de los dos lados."""
    line = lambda at: sum((Vector(at((i + 1) / 24)) - Vector(at(i / 24))).length for i in range(24)) * UV * scale
    size = line(lambda t: fn(t, 0.6)), line(lambda t: fn(0.5, t))
    tone = tint if callable(tint) else (lambda u, v, p: [c * (0.92 + 0.3 * noise.noise(Vector(p) * 1.3)) for c in tint])
    for lod in lods:
        a, b = (nu, nv) if lod == 0 else (max(2, nu // 3), max(2, nv // 3))
        us, vs = [i / a for i in range(a + 1)], [k / b for k in range(b + 1)]
        for flip in (False, True):
            def shifted(u, v, side=0.004 if flip else 0.0):
                return Vector(fn(u, v)) - Vector((side, side, side))
            surf(s, shifted, us, vs, mat, (lambda u, v, p: [c * 0.8 for c in tone(u, v, p)]) if flip else tone, (lod,),
                 lambda u, v, p: (u * size[0], v * size[1]), keep=keep, flip=flip)


# --- cosas ---------------------------------------------------------------------------------------------------------------
def crate(s, x, y, z, size=(0.9, 0.85, 0.9), yaw=0.0, solid=True, tint=None, roll=0.0, lod=BOTH):
    """Cajón de tablas con listones en los cantos."""
    w, h, d = size
    tint = tint or s.tint(0.15, 0.95)
    s.push(x, y, z, yaw, 0.0, roll)
    s.box((0, h / 2, 0), (w - 0.05, h - 0.03, d - 0.05), PLANKS, tint, lod, step=9)
    dark = [c * 0.8 for c in tint]
    for sx in (-1, 1):
        for yy in (0.05, h - 0.05):
            s.box((sx * (w / 2 - 0.02), yy, 0), (0.05, 0.10, d), PLANKS, dark, NEAR, step=9)
            s.box((0, yy, sx * (d / 2 - 0.02)), (w - 0.08, 0.10, 0.05), PLANKS, dark, NEAR, step=9)
        for sz in (-1, 1):
            s.box((sx * (w / 2 - 0.05), h / 2, sz * (d / 2 - 0.018)), (0.10, h - 0.2, 0.05), PLANKS, dark, NEAR, step=9)
    if solid:
        s.solid((0, h / 2, 0), (w, h, d))
    s.pop()


def fish_box(s, x, y, z, yaw=0.0, tint=None, size=(0.72, 0.26, 0.46), roll=0.0, tilt=0.0):
    """Cajón de pescado, abierto arriba."""
    w, h, d = size
    tint = tint or s.tint(0.2, 0.95)
    s.push(x, y, z, yaw, tilt, roll)
    s.box((0, 0.015, 0), (w, 0.03, d), PLANKS, tint, NEAR, step=9)
    for e in (-1, 1):
        for yy in (h * 0.28, h * 0.76):
            s.box((0, yy, e * (d / 2 - 0.01)), (w, h * 0.42, 0.02), PLANKS, tint, NEAR, step=9)
        s.box((e * (w / 2 - 0.012), h / 2, 0), (0.024, h, d - 0.04), PLANKS, [c * 0.85 for c in tint], NEAR, step=9)
    s.pop()


def sacks(s, x, y, z, rows=((3, 0), (2, 1)), yaw=0.0, tint=(0.85, 0.78, 0.62), solid=True):
    """Bolsas de arpillera apiladas: `rows` = (cuántas, en qué hilera)."""
    s.push(x, y, z, yaw)
    for count, level in rows:
        for i in range(count):
            cx = (i - (count - 1) / 2) * 0.62 + s.rng.uniform(-0.04, 0.04)
            sack(s, (cx, level * 0.21, s.rng.uniform(-0.05, 0.05)), s.rng.uniform(-0.15, 0.15) + math.pi / 2, tint)
    if solid:
        for count, lo, hi in ((rows[0][0], 0.0, 0.21), (rows[-1][0], 0.21, 0.21 * len(rows)))[:len(rows)]:
            s.solid((0, (lo + hi) / 2, 0), (count * 0.62, hi - lo + 0.01, 0.8))
    s.pop()


def sack(s, at, yaw=0.0, tint=(0.85, 0.78, 0.62), size=(0.82, 0.24, 0.52)):
    tone = s.tint(0.12)
    tone = [a * b for a, b in zip(tone, tint)]
    s.push(at[0], at[1], at[2], yaw)

    def shape(u, v):
        a, t = 2 * math.pi * u, v * 2 - 1
        k = max(0.0, 1 - abs(t) ** 3.2) ** 0.5
        return (t * size[0] / 2, size[1] * 0.5 + math.sin(a) * size[1] / 2 * (0.12 + 0.88 * k), math.cos(a) * size[2] / 2 * (0.55 + 0.45 * k))
    surf(s, shape, [i / 10 for i in range(11)], [0, 0.07, 0.2, 0.5, 0.8, 0.93, 1], CANVAS, tone, NEAR, lambda u, v, p: (u * 1.6, v * 1.0), flip=True)
    s.box((0, size[1] / 2, 0), (size[0] * 0.95, size[1] * 0.9, size[2] * 0.85), CANVAS, tone, FAR)
    s.pop()


def container(s, x, z, yaw, tint, y=0.0, length=6.06, open_end=False, tilt=0.0, roll=0.0, solid=True, door=2.0):
    """Contenedor de chapa: 2,44 de ancho y 2,59 de alto, con las puertas en su -z. `door` = cuánto se abrieron las hojas."""
    W, H, L = 2.44, 2.59, length
    s.push(x, y, z, yaw, tilt, roll)
    sheet = "corrugated_grey"
    dark = [c * 0.55 for c in tint]
    for e in (-1, 1):
        x0 = e * (W / 2 - 0.05)
        s.plane((x0, 0.12, -L / 2), (0, 0, L), (0, H - 0.22, 0), sheet, tint, BOTH, 1.0, (e, 0, 0))
        s.plane((x0 - e * 0.03, 0.12, -L / 2), (0, 0, L), (0, H - 0.22, 0), sheet, dark, BOTH, 1.0, (-e, 0, 0))
        for yy, high in ((0.08, 0.16), (H - 0.06, 0.12)):
            s.box((e * (W / 2 - 0.04), yy, 0), (0.08, high, L), PAINT, tint, BOTH, step=9)
        for sz in (-1, 1):
            s.box((e * (W / 2 - 0.07), H / 2, sz * (L / 2 - 0.07)), (0.14, H, 0.14), PAINT, tint, BOTH, step=2)
    s.plane((-W / 2 + 0.05, H - 0.05, -L / 2), (0, 0, L), (W - 0.1, 0, 0), sheet, tint, BOTH, 1.2, (0, 1, 0))
    s.plane((-W / 2 + 0.05, H - 0.08, -L / 2), (0, 0, L), (W - 0.1, 0, 0), sheet, dark, BOTH, 1.2, (0, -1, 0))
    s.plane((-W / 2 + 0.05, 0.15, -L / 2), (W - 0.1, 0, 0), (0, 0, L), PLANKS, (0.7, 0.66, 0.6), BOTH, 1.2, (0, 1, 0))
    for sz in (-1, 1):
        for yy, high in ((0.08, 0.16), (H - 0.06, 0.12)):
            s.box((0, yy, sz * (L / 2 - 0.05)), (W - 0.2, high, 0.10), PAINT, tint, BOTH, step=9)
        if sz > 0 or not open_end:
            for back, way in ((0, 1), (0.03, -1)):
                s.plane((-W / 2 + 0.1, 0.12, sz * (L / 2 - 0.05 - back)), (W - 0.2, 0, 0), (0, H - 0.22, 0), sheet, tint if way > 0 else dark, BOTH, 1.2, (0, 0, sz * way))
    leaf = W / 2 - 0.08
    for e in (-1, 1):
        turn = door * (1.0 if e < 0 else 0.86) if open_end else 0.0
        s.push(e * leaf, 0, -L / 2 - 0.02, turn * e)
        s.box((-e * leaf / 2, H / 2, 0), (leaf - 0.02, H - 0.26, 0.05), PAINT, tint, BOTH, step=1.2)
        for k in (0.3, 0.72):
            s.tube((-e * leaf * k, 0.12, -0.05), (-e * leaf * k, H - 0.12, -0.05), 0.02, sides=6, mat=RUST, tint=STEEL, lods=NEAR)
            s.box((-e * leaf * k + 0.1, 1.05, -0.06), (0.22, 0.04, 0.03), RUST, STEEL, NEAR)
        if open_end and solid:
            s.solid((-e * leaf / 2, H / 2, 0), (leaf, H, 0.08))
        s.pop()
    dz_y = abs((s.M.to_3x3() @ Vector((0, 0, 1))).y)
    dx_y = abs((s.M.to_3x3() @ Vector((1, 0, 0))).y)
    nz = 3 if dz_y * (L / 2) > 0.25 else (2 if dz_y * (L / 2) > 0.12 else 1)
    nx = 2 if dx_y * (W / 2) > 0.15 else 1
    if solid and open_end:
        for e in (-1, 1):
            for k in range(nz):
                zk = -L / 2 + L * (k + 0.5) / nz
                s.solid((e * (W / 2 - 0.05), H / 2, zk), (0.12, H, L / nz))
        for i in range(nx):
            xi = -W / 2 + W * (i + 0.5) / nx
            s.solid((xi, H / 2, L / 2 - 0.05), (W / nx, H, 0.12))
        cells(s, (-W / 2, H - 0.12, -L / 2), (W / 2, H, L / 2), (nx, 1, nz))
        cells(s, (-W / 2, -0.05, -L / 2), (W / 2, 0.15, L / 2), (nx, 1, nz))
    elif solid:
        if nx > 1 or nz > 1:
            cells(s, (-W / 2, 0.0, -L / 2), (W / 2, H, L / 2), (nx, 1, nz))
        else:
            s.solid((0, H / 2, 0), (W, H, L))
    s.pop()


def boat(s, length=4.4, beam=1.6, deep=0.62, paint=(0.40, 0.58, 0.66), band=(0.85, 0.82, 0.74), inside=(0.62, 0.60, 0.55), thwarts=3, solid=True, rows=8, cols=14):
    """Bote de madera con la quilla en y = 0 y la proa hacia -z. Se arma en el marco actual: dado vuelta es otro marco."""
    def half(t):
        return beam / 2 * math.sin(math.pi / 2 * min(1.0, t / 0.55 + 1e-4)) ** 0.75 * (1 - 0.2 * smooth((t - 0.65) / 0.35))

    def sheer(t):
        return deep * (1 + 0.42 * max(0.0, 1 - t / 0.55) ** 2 + 0.06 * smooth((t - 0.6) / 0.4))

    def shape(t, v, k=1.0):
        a = v * math.pi / 2
        y = sheer(t) * (1 - abs(math.cos(a)) ** 1.35)
        x = half(t) * math.copysign(abs(math.sin(a)) ** 0.8, a)
        return Vector((x * k, y + (1 - k) * 0.5 * (1 - abs(v)), -length / 2 + length * t - 0.45 * (y / deep) * (1 - t) ** 4))
    for lod in BOTH:
        n, m = (cols, rows) if lod == 0 else (6, 4)
        ts, vs = [i / n for i in range(n + 1)], [-1 + 2 * k / m for k in range(m + 1)]
        uv = lambda t, v, p: (v * beam * 0.6 * UV, t * length * UV)

        def outside(t, v, p):
            k = 0.88 + 0.35 * noise.noise(Vector((p.x * 2, p.y * 3, p.z * 1.2)))
            return [c * k for c in (band if abs(v) > 0.72 else paint)]
        surf(s, shape, ts, vs, PLANKS, outside, (lod,), uv, flip=True)
        surf(s, lambda t, v: shape(t, v, 0.94), ts, vs, PLANKS, [c * 0.85 for c in inside], (lod,), uv)
        end = [shape(1, v) for v in vs]
        flat = [(p.x * UV, p.y * UV) for p in end]
        s.poly(end, (0, 0, 1), flat, PLANKS, band, (lod,))
        s.poly([p - Vector((0, 0, 0.03)) for p in end], (0, 0, -1), flat, PLANKS, inside, (lod,))
        for e in (-1, 1):
            for a, b in zip(ts, ts[1:]):
                s.beam(shape(a, e) - Vector((e * 0.02, 0, 0)), shape(b, e) - Vector((e * 0.02, 0, 0)), 0.07, 0.045, TIMBER, (0.9, 0.85, 0.78), (lod,))
    s.beam(shape(0, 1) + Vector((0, 0.07, -0.03)), Vector((0, 0.0, -length / 2 + 0.05)), 0.07, 0.09, TIMBER, (0.9, 0.85, 0.78), NEAR)
    s.beam((0, -0.03, -length / 2 + 0.1), (0, -0.03, length / 2 - 0.02), 0.06, 0.08, TIMBER, (0.8, 0.75, 0.7), NEAR)
    for i in range(thwarts):
        t = 0.32 + 0.5 * i / max(1, thwarts - 1)
        s.box((0, sheer(t) * 0.68, -length / 2 + length * t), (half(t) * 1.80, 0.035, 0.24), PLANKS, inside, NEAR, step=9)
    for i in range(1, 8):
        t = i / 8 + 0.02
        line = [shape(t, v, 0.93) for v in (-0.95, -0.6, 0.0, 0.6, 0.95)]
        for a, b in zip(line, line[1:]):
            s.beam(a, b, 0.035, 0.03, TIMBER, (0.75, 0.7, 0.62), NEAR)
    if solid:
        dz_y = abs((s.M.to_3x3() @ Vector((0, 0, 1))).y)
        dx_y = abs((s.M.to_3x3() @ Vector((1, 0, 0))).y)
        nz = 2 if dz_y * (length / 2) > 0.12 else 1
        nx = 2 if dx_y * (beam / 2) > 0.10 else 1
        if nz > 1 or nx > 1:
            body_l = length * 0.80
            body_w = beam * 0.92
            for i in range(nx):
                xi = -body_w / 2 + body_w * (i + 0.5) / nx
                for k in range(nz):
                    zk = 0.25 - body_l / 2 + body_l * (k + 0.5) / nz
                    s.solid((xi, deep * 0.55, zk), (body_w / nx, deep * 1.05, body_l / nz))
        else:
            s.solid((0, deep * 0.55, 0.25), (beam * 0.92, deep * 1.05, length * 0.80))
        s.solid((0, deep * 0.72, -length * 0.38), (beam * 0.5, deep * 1.3, length * 0.24))


def pad(s, center, size, tint, fine=3.0, lods=NEAR):
    """Colchón, papel o lona doblada: caja con la trama más fina que la de una lona grande."""
    c, h = Vector(center), Vector(size) / 2
    for axis in range(3):
        a, b = [i for i in range(3) if i != axis]
        for e in (-1, 1):
            ring = []
            for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                p = c.copy()
                p[axis] += e * h[axis]
                p[a] += u * h[a]
                p[b] += v * h[b]
                ring.append(p)
            n = Vector((0, 0, 0))
            n[axis] = e
            s.poly(ring, n, [(p[a] * UV * fine, p[b] * UV * fine) for p in ring], CANVAS, tint, lods)


def oar(s, a, b, tint=(0.95, 0.88, 0.75)):
    a, b = Vector(a), Vector(b)
    s.tube(a, b, 0.022, sides=6, mat=PLANKS, tint=tint, lods=NEAR)
    s.beam(a.lerp(b, 0.78), b, 0.13, 0.018, PLANKS, tint, NEAR)


def trunk(s, a, b, r0=0.3, r1=0.2, sides=14, solid=True, tint=(0.85, 0.80, 0.72), broken=(False, True), bow=0.0, lods=BOTH, bits=1, twigs=0):
    """Tronco de `a` a `b`, apenas torcido, con las puntas quebradas en astillas. El choque va en `bits` tramos derechos."""
    a, b = Vector(a), Vector(b)
    d = b - a
    z = d.normalized()
    x = z.orthogonal().normalized()
    y = z.cross(x)
    seed = s.rng.uniform(0, 99)

    def shape(u, v):
        q = 2 * math.pi * u
        r = lerp(r0, r1, v) * (1 + 0.14 * noise.noise((math.cos(q) * 1.2 + seed, math.sin(q) * 1.2, v * d.length * 0.6)))
        off = y * (bow * 4 * v * (1 - v))
        return a + d * v + off + (x * math.cos(q) + y * math.sin(q)) * r
    around = max(1, round(2 * math.pi * r0 * UV * 1.2))
    for lod in lods:
        n, m = (sides, max(2, math.ceil(d.length / 1.1))) if lod == 0 else (6, 1)
        surf(s, shape, [i / n for i in range(n + 1)], [k / m for k in range(m + 1)], BARK, lambda u, v, p: [c * (0.9 + 0.3 * noise.noise(p)) for c in tint], (lod,),
             lambda u, v, p: (u * around, v * d.length * UV))
    for end, way, r, split in ((a, -1, r0, broken[0]), (b, 1, r1, broken[1])):
        ring = [end + (x * math.cos(2 * math.pi * i / sides) + y * math.sin(2 * math.pi * i / sides)) * r * 0.98 for i in range(sides)]
        s.poly(ring, z * way, [((p - end).dot(x) * UV, (p - end).dot(y) * UV) for p in ring], PLANKS, (0.95, 0.82, 0.62), lods)
        if split:
            for i in range(9):
                q, k = s.rng.uniform(0, 6.28), s.rng.uniform(0.1, 0.8)
                p = end + (x * math.cos(q) + y * math.sin(q)) * r * k
                s.tube(p - z * way * 0.05, p + z * way * r * s.rng.uniform(0.7, 2.4) + (x * math.cos(q) + y * math.sin(q)) * r * 0.2, r * 0.22, 0.004, sides=4, mat=PLANKS,
                       tint=(0.98, 0.84, 0.62), caps=False, lods=NEAR)
    for i in range(twigs):
        # Muñones de ramas, quebrados al ras.
        t, q = s.rng.uniform(0.35, 0.92), s.rng.uniform(0, 6.28)
        p, out = a + d * t, x * math.cos(q) + y * math.sin(q)
        long = r0 * s.rng.uniform(0.7, 2.6)
        s.tube(p + out * r0 * 0.6, p + out * (r0 + long) + z * long * 0.7, r0 * 0.30, r0 * 0.14, sides=6, mat=BARK, tint=tint, caps=False, lods=lods if i % 2 else NEAR)
    if solid:
        yaw = math.atan2(d.x, d.z)
        flat = math.hypot(d.x, d.z)
        r = (r0 + r1) * 0.42
        for i in range(bits):
            c = a + d * ((i + 0.5) / bits)
            if flat < 0.35 * d.length:
                s.solid(c, (r * 2, abs(d.y) / bits, r * 2), yaw)
            else:
                s.solid(c, (r * 2, r * 2, flat / bits + 0.04), yaw)


def mound(s, fn, nu, nv, mat="rock_quarry", tint=(0.62, 0.50, 0.38), lods=BOTH, solid=False):
    """Tierra o arena suelta: `fn(u, v)` de 0 a 1, vista de arriba.
    `solid`: `False` (default), `True` (grilla automática en XZ) o `(nx, nz)` para emitir cajas de choque del montículo."""
    for lod in lods:
        a, b = (nu, nv) if lod == 0 else (max(3, nu // 3), max(3, nv // 3))
        us, vs = [i / a for i in range(a + 1)], [k / b for k in range(b + 1)]
        p, q, r = Vector(fn(0.5, 0.5)), Vector(fn(0.55, 0.5)), Vector(fn(0.5, 0.55))
        surf(s, fn, us, vs, mat, lambda u, v, w: [c * (0.82 + 0.5 * fbm((w.x * 0.8, w.y, w.z * 0.8), 3)) for c in tint], (lod,),
             lambda u, v, w: (w.x * UV, w.z * UV + w.y * 0.3), flip=(q - p).cross(r - p).y < 0)
    if solid:
        su, sv = max(6, min(20, nu)), max(6, min(20, nv))
        pts = [Vector(fn(i / su, k / sv)) for i in range(su + 1) for k in range(sv + 1)]
        x0, x1 = min(pt.x for pt in pts), max(pt.x for pt in pts)
        z0, z1 = min(pt.z for pt in pts), max(pt.z for pt in pts)
        y_base = min(pt.y for pt in pts)
        if isinstance(solid, tuple):
            nx, nz = max(1, int(solid[0])), max(1, int(solid[1]))
        else:
            nx = max(1, min(4, round((x1 - x0) / 2.0)))
            nz = max(1, min(4, round((z1 - z0) / 2.0)))
        dx, dz = (x1 - x0) / nx, (z1 - z0) / nz
        if dx > 0.05 and dz > 0.05:
            for ix in range(nx):
                cx0, cx1 = x0 + ix * dx, x0 + (ix + 1) * dx
                for iz in range(nz):
                    cz0, cz1 = z0 + iz * dz, z0 + (iz + 1) * dz
                    ys = [pt.y for pt in pts if cx0 - 1e-4 <= pt.x <= cx1 + 1e-4 and cz0 - 1e-4 <= pt.z <= cz1 + 1e-4]
                    if not ys:
                        continue
                    top_y = max(ys) * 0.75 + (sum(ys) / len(ys)) * 0.25
                    h = top_y - y_base
                    if h > 0.12:
                        s.solid(((cx0 + cx1) / 2, y_base + h / 2, (cz0 + cz1) / 2), (dx, h, dz))
