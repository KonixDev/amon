"""Torre de vigía: torre de madera de patas cruzadas con escalera en tramos, cabina con balcón y reflector; abajo, el campamento
de los que miraban. El balcón está roto de los dos lados: a la caja militar se llega por un tablón o de un salto.

    blender -b --factory-startup -P watchtower.py -- <carpeta de salida> <carpeta blood/sites>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector, noise
from common_site import BOTH, FAR, NEAR, UV, WAVE, WAVE_DEEP, Site, lerp
from parts_monte import (CANVAS, CUT, DARK, IRON, PAINT, PLANK, chair, chest, cut_floor, deck,
                         plank_wall, rail, stairs, table)
from parts_rock import lathe, stone, surf

OUT, DATA = sys.argv[sys.argv.index("--") + 1:][:2]
s = Site("watchtower", seed=29)
R = s.rng

PACK = "fabric_pack"
RISE, RUN, N = 0.34, 0.30, 7
LEVEL = (N + 1) * RISE
FLOOR = LEVEL * 4
FOOT, HEAD = 3.0, 2.45
OXIDE = (1.0, 0.60, 0.46)


def half(y):
    """Media planta de la torre a esa altura, por el eje de las patas."""
    return lerp(FOOT, HEAD, min(1.0, max(0.0, y / (FLOOR - 0.2))))


def _spow(val, exp):
    return math.copysign(abs(val) ** exp, val) if val != 0.0 else 0.0


# --- Helpers locales de alta definición para la torre de vigía --------------------------------------------------------------
STROKES = {
    "V": [(0.0, 1.0, 0.5, 0.0), (0.5, 0.0, 1.0, 1.0)],
    "I": [(0.5, 0.0, 0.5, 1.0), (0.2, 1.0, 0.8, 1.0), (0.2, 0.0, 0.8, 0.0)],
    "G": [(0.9, 0.82, 0.72, 1.0), (0.72, 1.0, 0.22, 1.0), (0.22, 1.0, 0.05, 0.78), (0.05, 0.78, 0.05, 0.22),
          (0.05, 0.22, 0.22, 0.0), (0.22, 0.0, 0.82, 0.0), (0.82, 0.0, 0.95, 0.22), (0.95, 0.22, 0.95, 0.48), (0.52, 0.48, 0.95, 0.48)],
    "A": [(0.0, 0.0, 0.5, 1.0), (0.5, 1.0, 1.0, 0.0), (0.22, 0.36, 0.78, 0.36)],
}


def smooth_cable(s, a, b, sag=0.3, r=0.012, n=10, sides=8, mat=IRON, tint=(0.5, 0.48, 0.46), lods=NEAR):
    """Cable o cuerda catenaria de sección redonda y curva suave."""
    a, b = Vector(a), Vector(b)
    for lod in lods:
        segs = n if lod == 0 else max(3, n // 3)
        sd = sides if lod == 0 else max(5, sides // 2)
        prev = a
        for i in range(1, segs + 1):
            t = i / segs
            q = a.lerp(b, t) - Vector((0, sag * 4 * t * (1 - t), 0))
            s.tube(prev, q, r, sides=sd, mat=mat, tint=tint, caps=False, lods=(lod,))
            prev = q


def smooth_coil(s, x, y, z, r=0.30, turns=3, thick=0.025, tint=(0.78, 0.70, 0.52)):
    """Rollo de soga de sección redonda y vueltas suaves."""
    steps_per_turn = 22
    total = turns * steps_per_turn
    prev = None
    for i in range(total + 1):
        a = 2 * math.pi * i / steps_per_turn
        t = i / total
        q = Vector((x + math.cos(a) * r * (1 - 0.10 * math.sin(t * 9)), y + thick + t * thick * turns * 1.25, z + math.sin(a) * r * (1 - 0.08 * math.cos(t * 7))))
        if prev:
            s.tube(prev, q, thick, sides=10, mat=PLANK, tint=tint, caps=False, lods=NEAR)
        prev = q


def smooth_cloth(s, fn, nu, nv, mat=CANVAS, tint=(0.6, 0.62, 0.5), lods=BOTH, keep=None, uv_scale=1.0):
    """Tela o lona de doble cara con subdivisión alta en LOD0 y liviana en LOD1."""
    for lod in lods:
        a = nu if lod == 0 else max(2, nu // 4)
        b = nv if lod == 0 else max(2, nv // 3)
        us = [i / a for i in range(a + 1)]
        vs = [k / b for k in range(b + 1)]
        q = (Vector(fn(0.52, 0.5)) - Vector(fn(0.5, 0.5))).cross(Vector(fn(0.5, 0.52)) - Vector(fn(0.5, 0.5)))
        q = q.normalized() if q.length > 1e-6 else Vector((0, 1, 0))
        uv = lambda u, v, w: ((w.x + w.y * 0.3) * UV * uv_scale, (w.z + w.y) * UV * uv_scale)
        surf(s, fn, us, vs, mat, tint, (lod,), uv, keep if lod == 0 else None, smooth=True)
        surf(s, lambda u, v: Vector(fn(u, v)) - q * 0.010, us, vs, mat, [c * 0.78 for c in tint], (lod,), uv, keep if lod == 0 else None, flip=True, smooth=True)


def smooth_tin(s, o, u, v, mat=None, tint=None, lods=BOTH, curl=0.0):
    """Chapa acanalada con ondas senoidales reales y normales suaves en LOD0 (plana en LOD1)."""
    o, u, v = Vector(o), Vector(u), Vector(v)
    n = u.cross(v).normalized()
    u_hat = u.normalized()
    mat = mat or s.pick_sheet()
    tint = tint or s.tint(0.16)
    f, g = s.rng.randrange(19) * WAVE * UV, s.rng.random()
    w, L = u.length, v.length
    corner = s.rng.random()
    if 0 in lods:
        cols = max(4, round(w / WAVE * 4))
        rows = max(1, math.ceil(L / 1.4))
        k_wave = 2.0 * math.pi / WAVE

        def pt(i, k):
            a, b = i / cols, k / rows
            lift = WAVE_DEEP * math.cos(a * w * k_wave)
            if curl > 0.0:
                lift += curl * max(0.0, b - 0.55) ** 2 * 4.0 * (a if corner > 0.5 else 1 - a)
            return o + u * a + v * b + n * lift

        def nrm(i):
            a = i / cols
            slope = -WAVE_DEEP * k_wave * math.sin(a * w * k_wave)
            return (n - u_hat * slope).normalized()

        ns = [nrm(i) for i in range(cols + 1)]
        pts_grid = [[pt(i, k) for k in range(rows + 1)] for i in range(cols + 1)]
        for i in range(cols):
            for k in range(rows):
                p = [pts_grid[i][k], pts_grid[i + 1][k], pts_grid[i + 1][k + 1], pts_grid[i][k + 1]]
                uv = [(f + x / cols * w * UV, g + y / rows * L * UV) for x, y in ((i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1))]
                s.poly(p, n, uv, mat, tint, NEAR, [ns[i], ns[i + 1], ns[i + 1], ns[i]])
        uv = [(f, g), (f + w * UV, g), (f + w * UV, g + L * UV), (f, g + L * UV)]
        s.poly([q - n * (WAVE_DEEP + 0.003) for q in (o, o + u, o + u + v, o + v)], -n, uv, mat, [c * 0.80 for c in tint], NEAR)
    if 1 in lods:
        uv = [(f, g), (f + w * UV, g), (f + w * UV, g + L * UV), (f, g + L * UV)]
        s.poly([o, o + u, o + u + v, o + v], n, uv, mat, tint, FAR)
        s.poly([q - n * 0.006 for q in (o, o + u, o + u + v, o + v)], -n, uv, mat, [c * 0.80 for c in tint], FAR)


def smooth_tin_roof(s, o, along, down, rust=0.6, missing=0.0, skip=(), length=2.2, width=0.84):
    """Faldón de chapas acanaladas encimadas con ondas suaves."""
    o, along, down = Vector(o), Vector(along), Vector(down)
    n = along.cross(down).normalized()
    n = -n if n.y < 0 else n
    cols, rows = max(1, round(along.length / width)), max(1, math.ceil(down.length / length))
    ua, da, dd = along / cols, down / rows, down.normalized()
    for i in range(cols):
        for k in range(rows):
            if (i, k) in skip or s.rng.random() < missing:
                continue
            slip = s.rng.uniform(-0.03, 0.05) + (0.28 * s.rng.random() if s.rng.random() < 0.06 else 0)
            p = o + ua * i + da * k + n * (0.014 * (rows - k) + 0.008 * (i % 2) + s.rng.uniform(0, 0.004)) + dd * slip
            curl = s.rng.uniform(0.01, 0.05) if s.rng.random() < 0.16 else 0.0
            smooth_tin(s, p, ua * 1.05 + dd * s.rng.uniform(-0.012, 0.012), da * (1 + 0.10 / da.length), s.pick_sheet(rust), curl=curl)


def round_log(s, a, b, r, sides=20, tint=None, lods=BOTH, taper=0.94, rows=4, caps=(True, True), rough=0.032):
    """Tronco verdaderamente redondo con corteza orgánica, bordes biselados y tapas aserradas de corte irregular."""
    a, b = Vector(a), Vector(b)
    d = b - a
    L = d.length
    if L < 1e-4:
        return
    z = d / L
    x = z.orthogonal().normalized()
    y = z.cross(x)
    tint = tint or s.tint(0.14, 0.95)
    cut = [c * s.rng.uniform(0.78, 1.0) for c in CUT]
    seed = s.rng.uniform(0, 100)
    around = max(1, round(2 * math.pi * r * UV)) if r > 0.14 else max(0.35, 2 * math.pi * r * UV)
    bev = min(0.018, L * 0.06, r * 0.16)
    bt = bev / L

    def rad_at(ang, t):
        base_r = lerp(r, r * taper, t)
        if rough > 0.0:
            w = noise.noise(Vector((math.cos(ang) * 1.4 + seed, math.sin(ang) * 1.4, t * L * 0.9 + seed)))
            base_r *= 1.0 + rough * w
        if t < bt and caps[0]:
            k = t / bt
            base_r *= lerp(0.88, 1.0, math.sqrt(max(0.0, k)))
        elif t > 1.0 - bt and caps[1]:
            k = (1.0 - t) / bt
            base_r *= lerp(0.88, 1.0, math.sqrt(max(0.0, k)))
        return base_r

    def bark_fn(u, v):
        ang = 2 * math.pi * u
        q = rad_at(ang, v)
        return a.lerp(b, v) + (x * math.cos(ang) + y * math.sin(ang)) * q

    for lod in lods:
        n = sides if lod == 0 else max(10, sides // 2)
        us = [i / n for i in range(n + 1)]
        if lod == 0:
            vs = [0.0]
            if caps[0]:
                vs.append(bt)
            for k in range(1, rows):
                t = k / rows
                if (not caps[0] or t > bt + 0.02) and (not caps[1] or t < 1.0 - bt - 0.02):
                    vs.append(t)
            if caps[1]:
                vs.append(1.0 - bt)
            vs.append(1.0)
        else:
            vs = [0.0, 1.0]
        surf(s, bark_fn, us, vs, "bark_log", tint, (lod,), lambda u, v, p: (u * around, v * L * UV), flip=False, smooth=True)
        # Tapas aserradas con abanico radial (corte irregular en LOD0).
        for end_idx, (t_end, e_sign, has_cap) in enumerate(((0.0, -1, caps[0]), (1.0, 1, caps[1]))):
            if not has_cap:
                continue
            p_end = a if end_idx == 0 else b
            ring = []
            for i in range(n):
                ang = 2 * math.pi * i / n
                q = rad_at(ang, t_end)
                dv = (x * math.cos(ang) + y * math.sin(ang)) * q
                ring.append((p_end + dv, dv))
            c_off = z * (e_sign * (0.004 if lod == 0 else 0.0))
            center = p_end + c_off
            for i in range(n):
                p0, d0 = ring[i]
                p1, d1 = ring[(i + 1) % n]
                tone = [c * (0.94 + 0.06 * math.sin(i * 1.7 + seed)) for c in cut] if lod == 0 else cut
                s.poly([center, p0, p1], z * e_sign,
                       [(0.5, 0.5), (0.5 + d0.dot(x) * UV * 1.3, 0.5 + d0.dot(y) * UV * 1.3), (0.5 + d1.dot(x) * UV * 1.3, 0.5 + d1.dot(y) * UV * 1.3)],
                       PLANK, tone, (lod,))


def rounded_pouch(s, cx, cy, cz, rx, ry, rz, mat, tint, nu=20, nv=10, px=0.58, py=0.56, flat_back=0.0, pinch_top=0.0, bulge_low=0.0, rough=0.015, seed=0.0, lods=NEAR, uv_scale=1.6):
    """Volumen orgánico cerrado tipo superelipsoide para mochilas, bolsillos, almohadas y bolsas de arena (sin esquinas vivas)."""
    def pt(u, v):
        th = 2 * math.pi * u
        ph = lerp(-math.pi * 0.47, math.pi * 0.47, v)
        cp, sp = math.cos(ph), math.sin(ph)
        ct, st = math.cos(th), math.sin(th)
        sx = _spow(cp, py) * _spow(ct, px)
        sy = _spow(sp, py)
        sz = _spow(cp, py) * _spow(st, px)
        if flat_back > 0.0 and sz > 0.0:
            sz *= 1.0 - flat_back
        if pinch_top > 0.0 and sy > 0.0:
            k = 1.0 - pinch_top * (sy ** 1.4)
            sx *= k
            sz *= k
        if bulge_low > 0.0:
            low_f = math.exp(-((sy + 0.35) / 0.55) ** 2)
            sx *= 1.0 + bulge_low * 0.5 * low_f
            if sz < 0.0:
                sz *= 1.0 + bulge_low * low_f
        if rough > 0.0:
            w = noise.noise(Vector((sx * 2.2 + seed, sy * 2.2 + seed, sz * 2.2)))
            sx *= 1.0 + rough * w
            sz *= 1.0 + rough * w
        return (cx + sx * rx, cy + sy * ry, cz + sz * rz)

    for lod in lods:
        a = nu if lod == 0 else max(8, nu // 2)
        b = nv if lod == 0 else max(4, nv // 2)
        us = [i / a for i in range(a + 1)]
        vs = [k / b for k in range(b + 1)]
        surf(s, pt, us, vs, mat, tint, (lod,), lambda u, v, p: (u * 2 * math.pi * max(rx, rz) * UV * uv_scale, (p.y - cy + ry) * UV * uv_scale), flip=True, smooth=True)
        # Cierre suave de ambos polos sin huecos.
        for v_end, ny in ((0.0, -1), (1.0, 1)):
            ring = [Vector(pt(i / a, v_end)) for i in range(a)]
            pole = Vector((cx, cy + ny * ry, cz))
            for i in range(a):
                p0, p1 = ring[i], ring[(i + 1) % a]
                s.poly([pole, p0, p1], (0, ny, 0),
                       [(0.5, 0.5), (0.5 + (p0.x - cx) * UV * uv_scale, 0.5 + (p0.z - cz) * UV * uv_scale), (0.5 + (p1.x - cx) * UV * uv_scale, 0.5 + (p1.z - cz) * UV * uv_scale)],
                       mat, tint, (lod,))


def round_roll(s, a, b, r, mat=PACK, tint=(0.56, 0.32, 0.24), sides=20, rows=6, cinch=(0.28, 0.72), strap_mat=PACK, strap_tint=(0.30, 0.19, 0.12), lods=NEAR):
    """Manta o bolsa de dormir enrollada: cilindro orgánico con cintura apretada por correas de cuero, hebillas y espiral en los extremos."""
    a, b = Vector(a), Vector(b)
    d = b - a
    L = d.length
    z = d / L
    x = z.orthogonal().normalized()
    y = z.cross(x)
    seed = s.rng.uniform(0, 60)

    def rad_at(ang, t):
        q = r * (1.0 + 0.03 * noise.noise(Vector((math.cos(ang) * 2 + seed, math.sin(ang) * 2, t * 5 + seed))))
        for c_t in cinch:
            q *= 1.0 - 0.095 * math.exp(-((t - c_t) / 0.065) ** 2)
        if t < 0.05:
            q *= lerp(0.90, 1.0, t / 0.05)
        elif t > 0.95:
            q *= lerp(0.90, 1.0, (1.0 - t) / 0.05)
        return q

    def fn(u, v):
        ang = 2 * math.pi * u
        q = rad_at(ang, v)
        return a.lerp(b, v) + (x * math.cos(ang) + y * math.sin(ang)) * q

    for lod in lods:
        n = sides if lod == 0 else max(8, sides // 2)
        us = [i / n for i in range(n + 1)]
        vs = [0.0, 0.05, 0.18, 0.28, 0.38, 0.50, 0.62, 0.72, 0.82, 0.95, 1.0] if lod == 0 else [0.0, 0.5, 1.0]
        surf(s, fn, us, vs, mat, tint, (lod,), lambda u, v, p: (u * 2 * math.pi * r * UV * 1.8, v * L * UV * 1.8), flip=False, smooth=True)
        # Extremos con leve cavidad concéntrica que insinúa las capas enrolladas.
        for end_idx, (t_end, es) in enumerate(((0.0, -1), (1.0, 1))):
            p_end = a if end_idx == 0 else b
            outer = [p_end + (x * math.cos(2 * math.pi * i / n) + y * math.sin(2 * math.pi * i / n)) * rad_at(2 * math.pi * i / n, t_end) for i in range(n)]
            if lod == 0:
                inner = [p_end - z * (es * 0.014) + (x * math.cos(2 * math.pi * i / n) + y * math.sin(2 * math.pi * i / n)) * (r * 0.48) for i in range(n)]
                center = p_end - z * (es * 0.022)
                for i in range(n):
                    j = (i + 1) % n
                    s.poly([outer[i], outer[j], inner[j], inner[i]], z * es, [(0.1, 0.1), (0.3, 0.1), (0.3, 0.3), (0.1, 0.3)], mat, [c * 0.86 for c in tint], NEAR)
                    s.poly([center, inner[i], inner[j]], z * es, [(0.5, 0.5), (0.6, 0.5), (0.5, 0.6)], mat, [c * 0.68 for c in tint], NEAR)
            else:
                s.poly(outer, z * es, [(0.2, 0.2) for _ in outer], mat, [c * 0.85 for c in tint], FAR)
    # Correas de cuero abrazando el rollo con hebilla metálica.
    for c_t in cinch:
        pm = a.lerp(b, c_t)
        s.tube(pm - z * 0.014, pm + z * 0.014, r * 0.96, sides=sides, mat=strap_mat, tint=strap_tint, caps=True, lods=NEAR)
        s.push(pm.x, pm.y, pm.z)
        # Pequeña hebilla metálica en el frente del rollo.
        bk = pm + x * (r * 0.96)
        s.pop()
        s.box((bk.x, bk.y, bk.z), (0.022, 0.036, 0.036), IRON, (0.76, 0.64, 0.40), NEAR, bevel=0.004)


def buckle(s, x, y, z, w=0.038, h=0.034, d=0.014, yaw=0.0, tilt=0.0, tint=(0.76, 0.64, 0.40)):
    """Hebilla metálica (latón/hierro) con marco real y pasador central."""
    s.push(x, y, z, yaw, tilt)
    t = 0.006
    s.box((-w / 2 + t / 2, 0, 0), (t, h, d), IRON, tint, NEAR, bevel=0.002)
    s.box((w / 2 - t / 2, 0, 0), (t, h, d), IRON, tint, NEAR, bevel=0.002)
    s.box((0, h / 2 - t / 2, 0), (w, t, d), IRON, tint, NEAR, bevel=0.002)
    s.box((0, -h / 2 + t / 2, 0), (w, t, d), IRON, tint, NEAR, bevel=0.002)
    s.box((0, 0, 0), (w - t, t * 0.8, d * 0.8), IRON, [c * 0.88 for c in tint], NEAR, bevel=0.002)
    s.pop()


def strap_strip(s, points, width=0.032, thick=0.010, mat=PACK, tint=(0.30, 0.19, 0.12), lods=NEAR):
    """Cinta/correa curva con espesor real siguiendo una lista de puntos 3D."""
    pts = [Vector(p) for p in points]
    for a, b in zip(pts, pts[1:]):
        if (b - a).length > 1e-4:
            s.beam(a, b, width, thick, mat, tint, lods, bevel=min(0.003, thick * 0.32))


def backpack(s, x, y, z, yaw=0.0, tint=(0.48, 0.52, 0.36)):
    """Mochila de expedición realista en `fabric_pack` (cuero/lona gastada): cuerpo orgánico, base reforzada, solapa curva,
    bolsillos delantero y laterales con fuelle, correas con hebillas de latón, tirantes acolchados, manija y manta arrollada."""
    s.push(x, y, z, yaw)
    leather = (0.32, 0.21, 0.13)
    leather_hi = (0.40, 0.27, 0.17)
    brass = (0.76, 0.64, 0.40)
    lid_tint = tuple(c * 0.84 for c in tint)
    pocket_tint = tuple(c * 0.93 for c in tint)

    # 1. Cuerpo principal orgánico (sección tipo riñón: espalda más plana en +Z, panza rellena en -Z, base más asentada).
    rounded_pouch(s, 0.0, 0.255, 0.0, 0.185, 0.245, 0.125, PACK, tint, nu=24, nv=12, px=0.56, py=0.56,
                  flat_back=0.18, pinch_top=0.14, bulge_low=0.16, rough=0.020, seed=x + z, lods=BOTH, uv_scale=2.2)

    # 2. Base reforzada de cuero oscuro envolviendo el fondo.
    rounded_pouch(s, 0.0, 0.072, 0.0, 0.190, 0.072, 0.130, PACK, leather, nu=22, nv=6, px=0.56, py=0.52,
                  flat_back=0.18, bulge_low=0.10, rough=0.012, seed=x + 7.0, lods=NEAR, uv_scale=2.4)

    # 3. Solapa superior envolvente (top hood) cayendo con curva natural sobre el frente (-Z).
    def lid_fn(u, v):
        # u: izquierda (-1) a derecha (+1); v: desde espalda alta (0) pasa por arriba (0.4) hasta borde frontal (1).
        ux = (u - 0.5) * 2.0
        w = lerp(0.168, 0.196, math.sin(v * math.pi * 0.75)) * (1.0 - 0.06 * abs(ux) ** 3)
        xx = ux * w
        if v < 0.45:
            t = v / 0.45
            yy = lerp(0.455, 0.522, math.sin(t * math.pi * 0.5)) - 0.022 * (ux * ux)
            zz = lerp(0.095, -0.045, t) - 0.018 * (1.0 - ux * ux)
        else:
            t = (v - 0.45) / 0.55
            yy = lerp(0.522, 0.345, t ** 1.25) - 0.022 * (ux * ux) * (1.0 - 0.3 * t)
            zz = lerp(-0.045, -0.145, math.sin(t * math.pi * 0.5)) - 0.016 * (1.0 - ux * ux)
        yy += 0.004 * math.sin(u * 14.0) * v
        return (xx, yy, zz)

    us_l = [i / 18 for i in range(19)]
    vs_l = [k / 10 for k in range(11)]
    surf(s, lid_fn, us_l, vs_l, PACK, lid_tint, NEAR, lambda u, v, p: (u * 0.55, v * 0.48), flip=True, smooth=True)
    surf(s, lambda u, v: Vector(lid_fn(u, v)) + Vector((0, -0.012, 0.010)), us_l, vs_l, PACK, [c * 0.65 for c in lid_tint], NEAR, lambda u, v, p: (u * 0.55, v * 0.48), flip=False, smooth=True)
    # Ribete de cuero en el borde frontal de la solapa.
    rim_pts = [Vector(lid_fn(i / 14, 1.0)) for i in range(15)]
    for p0, p1 in zip(rim_pts, rim_pts[1:]):
        s.tube(p0, p1, 0.0085, sides=8, mat=PACK, tint=leather, caps=False, lods=NEAR)

    # 4. Bolsillo delantero abombado con fuelle y tapita curva.
    rounded_pouch(s, 0.0, 0.165, -0.142, 0.125, 0.105, 0.044, PACK, pocket_tint, nu=18, nv=8, px=0.58, py=0.58,
                  flat_back=0.35, rough=0.016, seed=12.3, lods=NEAR, uv_scale=2.5)
    rounded_pouch(s, 0.0, 0.258, -0.146, 0.128, 0.028, 0.048, PACK, lid_tint, nu=16, nv=5, px=0.56, py=0.55,
                  flat_back=0.35, rough=0.010, seed=15.1, lods=NEAR, uv_scale=2.5)
    strap_strip(s, [(0.0, 0.278, -0.176), (0.0, 0.232, -0.188), (0.0, 0.168, -0.186)], width=0.026, thick=0.008, mat=PACK, tint=leather)
    buckle(s, 0.0, 0.215, -0.191, w=0.034, h=0.030, d=0.012, tint=brass)

    # 5. Dos bolsillos laterales con fuelle, solapa y correa de compresión.
    for sx in (-1, 1):
        rounded_pouch(s, sx * 0.192, 0.185, 0.005, 0.044, 0.115, 0.082, PACK, pocket_tint, nu=16, nv=8, px=0.58, py=0.58,
                      rough=0.016, seed=20.0 + sx, lods=NEAR, uv_scale=2.5)
        rounded_pouch(s, sx * 0.194, 0.290, 0.005, 0.047, 0.026, 0.086, PACK, lid_tint, nu=14, nv=5, px=0.56, py=0.56,
                      rough=0.010, seed=25.0 + sx, lods=NEAR, uv_scale=2.5)
        # Correa vertical lateral + correa horizontal de compresión con hebilla.
        strap_strip(s, [(sx * 0.232, 0.305, 0.005), (sx * 0.238, 0.240, 0.005), (sx * 0.234, 0.155, 0.005)], width=0.024, thick=0.008, mat=PACK, tint=leather)
        buckle(s, sx * 0.240, 0.235, 0.005, w=0.030, h=0.028, d=0.012, yaw=math.pi / 2, tint=brass)
        strap_strip(s, [(sx * 0.185, 0.350, -0.075), (sx * 0.198, 0.350, 0.005), (sx * 0.185, 0.350, 0.078)], width=0.022, thick=0.008, mat=PACK, tint=leather_hi)

    # 6. Dos correas frontales principales de cierre desde la solapa hasta abajo, con hebillas metálicas.
    for sx in (-1, 1):
        cx = sx * 0.098
        pts = [
            (cx, 0.495, -0.010), (cx, 0.478, -0.088), (cx, 0.422, -0.140),
            (cx, 0.348, -0.154), (cx, 0.278, -0.148), (cx, 0.185, -0.142),
        ]
        strap_strip(s, pts, width=0.030, thick=0.010, mat=PACK, tint=leather)
        buckle(s, cx, 0.335, -0.156, w=0.038, h=0.034, d=0.014, tint=brass)
        # Remache de latón arriba de la solapa.
        s.tube((cx, 0.496, -0.010), (cx, 0.506, -0.010), 0.008, sides=8, mat=IRON, tint=brass, lods=NEAR)

    # 7. Correas de hombro acolchadas (espalda +Z) con caída ergonómica y correas inferiores.
    for sx in (-1, 1):
        bx = sx * 0.088
        sh_pts = [
            (bx * 0.85, 0.445, 0.102),
            (bx * 1.05, 0.415, 0.148),
            (bx * 1.22, 0.330, 0.165),
            (bx * 1.26, 0.220, 0.158),
            (bx * 1.18, 0.125, 0.135),
            (bx * 1.02, 0.068, 0.105),
        ]
        strap_strip(s, sh_pts, width=0.052, thick=0.016, mat=PACK, tint=leather_hi)
        # Costura/refuerzo de correa de ajuste.
        buckle(s, bx * 1.18, 0.135, 0.142, w=0.036, h=0.028, d=0.012, tint=brass)

    # 8. Manija superior de agarre (arco tubular curvo).
    h_pts = [Vector((-0.075 + 0.15 * i / 8, 0.485 + 0.058 * math.sin(math.pi * i / 8), 0.075 + 0.022 * math.sin(math.pi * i / 8))) for i in range(9)]
    for p0, p1 in zip(h_pts, h_pts[1:]):
        s.tube(p0, p1, 0.011, sides=10, mat=PACK, tint=leather, caps=False, lods=NEAR)

    # 9. Manta arrollada atada arriba con 2 correas de cuero y hebillas.
    round_roll(s, (-0.215, 0.565, 0.015), (0.215, 0.565, 0.015), 0.074, mat=PACK, tint=(0.60, 0.30, 0.23),
               sides=20, cinch=(0.24, 0.76), strap_mat=PACK, strap_tint=leather, lods=BOTH)
    s.pop()


def boots_pair(s, x, y, z, yaw=0.0):
    """Par de borcegos de cuero gastado con suela moldeada, puntera redondeada, caña orgánica y cordones."""
    s.push(x, y, z, yaw)
    leather = (0.36, 0.23, 0.15)
    leather_collar = (0.28, 0.19, 0.13)
    sole = (0.16, 0.15, 0.15)
    lace = (0.58, 0.50, 0.38)
    for sx, dyaw, dz in ((-0.10, 0.14, 0.0), (0.10, -0.20, 0.05)):
        s.push(sx, 0, dz, dyaw)
        # Suela con taco diferenciado y arco plantar.
        rounded_pouch(s, 0.0, 0.016, -0.025, 0.056, 0.018, 0.142, DARK, sole, nu=16, nv=5, px=0.52, py=0.45, rough=0.004, lods=NEAR)
        rounded_pouch(s, 0.0, 0.018, 0.072, 0.050, 0.020, 0.044, DARK, sole, nu=14, nv=4, px=0.52, py=0.45, rough=0.004, lods=NEAR)
        # Empeine y puntera redondeada en cuero `PACK`.
        rounded_pouch(s, 0.0, 0.062, -0.032, 0.053, 0.046, 0.128, PACK, leather, nu=18, nv=8, px=0.62, py=0.60, pinch_top=0.18, rough=0.012, seed=sx * 10, lods=NEAR, uv_scale=2.6)
        # Puntera reforzada adelante.
        rounded_pouch(s, 0.0, 0.056, -0.112, 0.048, 0.038, 0.046, PACK, [c * 0.86 for c in leather], nu=14, nv=6, px=0.72, py=0.70, rough=0.008, lods=NEAR, uv_scale=2.6)
        # Caña cilíndrica orgánica con collarín acolchado.
        lathe(s, [(0.052, 0.055), (0.054, 0.115), (0.052, 0.195), (0.056, 0.235), (0.048, 0.248), (0.038, 0.235)], PACK, 16, leather, NEAR, center=(0.0, 0.045))
        lathe(s, [(0.055, 0.222), (0.059, 0.236), (0.052, 0.252), (0.044, 0.246)], PACK, 16, leather_collar, NEAR, center=(0.0, 0.045))
        # Cordones cruzados en el empeine/caña.
        for k in range(4):
            yy = 0.095 + k * 0.036
            zz = lerp(-0.042, -0.006, k / 3)
            s.tube((-0.026, yy, zz), (0.026, yy + 0.012, zz + 0.008), 0.0045, sides=6, mat=PACK, tint=lace, lods=NEAR)
            s.tube((0.026, yy, zz), (-0.026, yy + 0.012, zz + 0.008), 0.0045, sides=6, mat=PACK, tint=lace, lods=NEAR)
        s.pop()
    s.pop()


def sleeping_bag(s, x, y, z, yaw=0.0, tint=(0.36, 0.44, 0.34), rolled=False):
    """Bolsa de dormir realista en `fabric_pack`, extendida con costuras acolchadas o enrollada con correas de cuero."""
    s.push(x, y, z, yaw)
    if rolled:
        round_roll(s, (-0.30, 0.125, 0), (0.30, 0.125, 0), 0.125, mat=PACK, tint=tint, sides=22,
                   cinch=(0.24, 0.76), strap_mat=PACK, strap_tint=(0.28, 0.18, 0.12), lods=NEAR)
    else:
        # Colchoneta/bolsa acolchada con 8 baffles transversales suaves.
        def bag_fn(u, v):
            th = 2 * math.pi * u
            zz = lerp(-0.84, 0.88, v)
            # Ancho ergonómico: hombros anchos, pies algo más angostos.
            w = 0.37 * (1.0 - 0.24 * max(0.0, (v - 0.45) / 0.55) ** 1.4) * (1.0 - 0.18 * max(0.0, (0.18 - v) / 0.18) ** 2)
            # Costuras acolchadas transversales (baffles).
            puff = 0.84 + 0.16 * abs(math.sin(v * 8.0 * math.pi))
            h = 0.068 * puff * (1.0 - 0.25 * max(0.0, (v - 0.78) / 0.22))
            xx = _spow(math.cos(th), 0.55) * w
            yy = (0.5 + 0.5 * _spow(math.sin(th), 0.60)) * h * 2.0 + 0.008 * noise.noise(Vector((u * 4, v * 8, x)))
            return (xx, max(0.004, yy), zz)

        us = [i / 20 for i in range(21)]
        vs = [k / 18 for k in range(19)]
        surf(s, bag_fn, us, vs, PACK, tint, NEAR, lambda u, v, p: (p.x * UV * 2.2, p.z * UV * 2.2), flip=True, smooth=True)
        # Doblez superior del forro interior y almohada mullida.
        rounded_pouch(s, 0.0, 0.095, -0.56, 0.34, 0.036, 0.16, PACK, (0.78, 0.74, 0.64), nu=16, nv=6, px=0.55, py=0.60, lods=NEAR, uv_scale=2.2)
        rounded_pouch(s, 0.0, 0.120, -0.76, 0.24, 0.072, 0.14, PACK, (0.84, 0.80, 0.70), nu=16, nv=8, px=0.68, py=0.68, rough=0.02, lods=NEAR, uv_scale=2.2)
    s.pop()


def round_bunk(s, x, y, z, yaw=0.0, long=1.9, wide=0.85, blanket=(0.38, 0.44, 0.34), high=0.42, solid=True):
    """Catre con bastidor biselado, colchón orgánico mullido, manta de pliegues suaves y almohada blanda."""
    s.push(x, y, z, yaw)
    with s.beveled(0.010):
        for sx in (-1, 1):
            for sz in (-1, 1):
                s.box((sx * (wide / 2 - 0.04), high * 0.6 if sz > 0 else high * 0.95, sz * (long / 2 - 0.04)),
                      (0.07, high * 1.2 if sz > 0 else high * 1.9, 0.07), DARK, lods=NEAR)
            s.box((sx * (wide / 2 - 0.02), high - 0.06, 0), (0.04, 0.12, long - 0.1), DARK, lods=NEAR)
        s.box((0, high + 0.35, -long / 2 + 0.03), (wide - 0.1, 0.12, 0.03), PLANK, lods=NEAR)
    # Colchón redondeado con volumen orgánico en `PACK` (no caja rígida de arpillera).
    rounded_pouch(s, 0.0, high + 0.065, 0.0, (wide - 0.05) / 2, 0.088, (long - 0.08) / 2, PACK, (0.82, 0.79, 0.71),
                  nu=20, nv=10, px=0.48, py=0.52, rough=0.016, seed=x * 3.1, lods=BOTH, uv_scale=1.8)

    # Manta mullida con caída suave sobre ambos bordes.
    def quilt(u, v):
        ux = (u - 0.5) * 2.0
        drop = max(0.0, abs(ux) - 0.84) / 0.16
        wrinkle = 0.018 * noise.noise(Vector((u * 6.0, v * 8.0, x))) + 0.008 * math.sin(u * 18.0 + v * 6.0)
        return (ux * wide * 0.535, high + 0.155 + wrinkle - 0.18 * (drop ** 1.6), (v - 0.5) * long)

    surf(s, quilt, [i / 20 for i in range(21)], [0.34 + 0.66 * k / 16 for k in range(17)], PACK, blanket, NEAR,
         lambda u, v, p: (p.x * UV * 2.0, p.z * UV * 2.0), flip=True, smooth=True)
    # Almohada blanda mullida.
    rounded_pouch(s, 0.0, high + 0.185, -long / 2 + 0.27, wide * 0.34, 0.075, 0.17, PACK, (0.88, 0.85, 0.78),
                  nu=18, nv=8, px=0.68, py=0.68, rough=0.025, seed=z * 2.3, lods=NEAR, uv_scale=2.0)
    if solid:
        s.solid((0, (high + 0.14) / 2, 0), (wide, high + 0.14, long))
    s.pop()


def round_sandbag(s, x, y, z, yaw=0.0, k=1.0, tint=None):
    """Bolsa de arena mullida con forma de almohadón orgánico (sin aristas picudas)."""
    s.push(x, y + 0.105 * k, z, yaw)
    t = tint or s.tint(0.18, 0.74)
    rounded_pouch(s, 0.0, 0.0, 0.0, 0.295 * k, 0.115 * k, 0.185 * k, CANVAS, t,
                  nu=14, nv=7, px=0.62, py=0.58, rough=0.045, seed=x * 7 + z * 3, lods=BOTH, uv_scale=1.5)
    s.pop()


def round_stump(s, x, z, r=0.32, h=0.45, axe=False, solid=True):
    """Tocón orgánico de 24 lados con raíces acampanadas, corte biselado y hacha realista clavada."""
    seed = s.rng.uniform(0, 80)
    cut = [c * s.rng.uniform(0.82, 1.0) for c in CUT]
    around = max(1, round(2 * math.pi * r * UV))

    def trunk_fn(u, v):
        ang = 2 * math.pi * u
        flute = 1.0 + 0.11 * math.sin(ang * 5 + seed) * (1.0 - v) ** 1.8 + 0.04 * noise.noise(Vector((math.cos(ang) * 2 + seed, math.sin(ang) * 2, v * 3)))
        flare = 1.0 + 0.36 * (1.0 - v) ** 2.4
        bev = lerp(0.90, 1.0, (1.0 - v) / 0.06) if v > 0.94 else 1.0
        q = r * flare * flute * bev
        return (x + math.cos(ang) * q, lerp(-0.06, h, v), z + math.sin(ang) * q)

    for lod in BOTH:
        n = 24 if lod == 0 else 12
        vs = [0.0, 0.15, 0.35, 0.60, 0.85, 0.94, 1.0] if lod == 0 else [0.0, 0.45, 1.0]
        surf(s, trunk_fn, [i / n for i in range(n + 1)], vs, "bark_log", s.tint(0.12, 0.92), (lod,),
             lambda u, v, p: (u * around, p.y * UV), flip=True, smooth=True)
        ring = [Vector(trunk_fn(i / n, 1.0)) for i in range(n)]
        ctr = Vector((x, h + 0.005, z))
        for i in range(n):
            p0, p1 = ring[i], ring[(i + 1) % n]
            s.poly([ctr, p0, p1], (0, 1, 0),
                   [(0.5, 0.5), (0.5 + (p0.x - x) * UV * 1.4, 0.5 + (p0.z - z) * UV * 1.4), (0.5 + (p1.x - x) * UV * 1.4, 0.5 + (p1.z - z) * UV * 1.4)],
                   PLANK, cut, (lod,))
    if axe:
        # Mango curvo ergonómico de hacha (tubo multisegmento de 12 lados con pomo).
        pts = [
            Vector((x + 0.01, h + 0.02, z)),
            Vector((x + 0.10, h + 0.12, z + 0.04)),
            Vector((x + 0.21, h + 0.22, z + 0.08)),
            Vector((x + 0.32, h + 0.33, z + 0.12)),
            Vector((x + 0.43, h + 0.42, z + 0.17)),
            Vector((x + 0.48, h + 0.45, z + 0.20)),
        ]
        rads = [0.022, 0.020, 0.018, 0.019, 0.022, 0.027]
        for (p0, r0), (p1, r1) in zip(zip(pts, rads), zip(pts[1:], rads[1:])):
            s.tube(p0, p1, r0, r1, sides=12, mat=PLANK, tint=(0.94, 0.80, 0.60), caps=(p1 == pts[-1]), lods=NEAR)
        # Cabeza de hierro forjado biselada con ojo y cuña de filo clavada en el tocón.
        with s.beveled(0.008):
            s.push(x + 0.03, h + 0.045, z, 0.35, roll=-0.22)
            s.box((0.035, 0.02, 0.0), (0.095, 0.085, 0.042), IRON, (0.58, 0.56, 0.54), NEAR)
            s.box((-0.055, 0.01, 0.0), (0.115, 0.125, 0.020), IRON, (0.72, 0.72, 0.75), NEAR)
            s.pop()
    if solid:
        s.solid((x, h / 2, z), (r * 1.8, h, r * 1.8))


def round_firewood(s, x, z, yaw, long=2.6, high=1.15, deep=0.42, y=0.0, solid=True, back=True):
    """Leña estibada de troncos redondos (14 lados) con corte aserrado natural y parantes biselados."""
    s.push(x, y, z, yaw)
    r = 0.085
    cols, rows = int(long / (r * 2)), int(high / (r * 1.75))
    for k in range(rows):
        for i in range(cols - (k % 2)):
            if k == rows - 1 and s.rng.random() < 0.5:
                continue
            q = -long / 2 + r + i * r * 2 + (k % 2) * r
            d = s.rng.uniform(-0.04, 0.04)
            rr = r * s.rng.uniform(0.82, 1.02)
            cy = r + k * r * 1.75
            if k == rows - 1 or i in (0, cols - 1 - (k % 2)):
                round_log(s, (q, cy, -deep / 2 + d), (q, cy, deep / 2 + d), rr, sides=14, lods=NEAR, rows=2, rough=0.05)
            else:
                # Tapas aserradas redondas de 12 lados en el frente y atrás.
                n_cap = 12
                cut = [c * s.rng.uniform(0.68, 1.0) for c in CUT]
                for e in (-1, 1) if back else (-1,):
                    zc = e * deep / 2 + d
                    ctr = Vector((q, cy, zc + e * 0.004))
                    ring = [Vector((q + math.cos(2 * math.pi * j / n_cap) * rr, cy + math.sin(2 * math.pi * j / n_cap) * rr, zc)) for j in range(n_cap)]
                    for j in range(n_cap):
                        p0, p1 = ring[j], ring[(j + 1) % n_cap]
                        s.poly([ctr, p0, p1], (0, 0, e), [(0.5, 0.5), (0.5 + (p0.x - q) * 0.8, 0.5 + (p0.y - cy) * 0.8), (0.5 + (p1.x - q) * 0.8, 0.5 + (p1.y - cy) * 0.8)], PLANK, cut, NEAR)
    top = rows * r * 1.75
    s.box((0, top / 2 - 0.05, 0), (long - 0.10, top - 0.12, deep - 0.08), "bark_log", (0.45, 0.42, 0.38), BOTH, step=3, bevel=0.020)
    for e in (-1, 1):
        round_log(s, (e * (long / 2 + 0.05), -0.2, 0), (e * (long / 2 + 0.09), top + 0.15, 0), 0.052, sides=16, lods=BOTH, rows=2, caps=(False, True))
    if solid:
        s.solid((0, top / 2, 0), (long + 0.1, top, deep))
    s.pop()


def round_campfire(s, x, z, r=0.52):
    """Fogón apagado: piedras redondeadas (cuts=3), ceniza orgánica y leños quemados redondos (14 lados)."""
    # Ceniza suave.
    def ash_fn(u, v):
        a = 2 * math.pi * u
        k = v * (1 + 0.14 * noise.noise(Vector((math.cos(a) * 1.4 + x, math.sin(a) * 1.4, z))))
        up = 0.075 * max(0.0, (math.cos(min(1.0, v) * math.pi) + 1) / 2)
        return (x + math.cos(a) * r * 0.88 * k, up - 0.02 * v, z + math.sin(a) * r * 0.88 * k)
    surf(s, ash_fn, [i / 18 for i in range(19)], [k / 4 for k in range(5)], "gravel_ballast", (0.30, 0.29, 0.28), NEAR, lambda u, v, p: (p.x * UV, p.z * UV), smooth=True)
    # Ruedo de piedras de río redondeadas.
    for i in range(10):
        a = 2 * math.pi * i / 10 + s.rng.uniform(-0.10, 0.10)
        k = s.rng.uniform(0.22, 0.31)
        stone(s, (x + math.cos(a) * r, 0.065, z + math.sin(a) * r), (k, k * 0.70, k * 0.85), "rock_quarry", cuts=3, yaw=a, lods=NEAR)
    # Leños carbonizados redondos.
    for i in range(5):
        a = i * 1.35 + 0.3
        round_log(s, (x + math.cos(a) * r * 0.74, 0.055, z + math.sin(a) * r * 0.74),
                  (x - math.cos(a) * 0.08, 0.21, z - math.sin(a) * 0.08),
                  0.044, sides=14, tint=(0.22, 0.20, 0.19), lods=NEAR, rows=2, rough=0.06)


def jerrycan(s, x, y, z, yaw=0.0, tint=(0.64, 0.20, 0.16), lying=False):
    """Bidón metálico tipo jerrycan de 20 L con cantos estampados suaves, manija tubular, tapa redonda y nervios en X."""
    s.push(x, y, z, yaw)
    if lying:
        s.push(0, 0.09, 0, 0, 0, math.pi / 2)
        s.push(0, -0.23, 0)
    s.box((0, 0.21, 0), (0.17, 0.42, 0.33), PAINT, tint, NEAR, step=2, bevel=0.024)
    # Manija triple tubular redonda y pico roscado.
    for dz in (-0.11, 0.0, 0.11):
        s.tube((0, 0.415, dz), (0, 0.470, dz), 0.015, sides=10, mat=PAINT, tint=[c * 0.88 for c in tint], lods=NEAR)
    s.tube((0, 0.470, -0.115), (0, 0.470, 0.115), 0.014, sides=10, mat=PAINT, tint=[c * 0.92 for c in tint], lods=NEAR)
    s.tube((0.0, 0.410, -0.11), (0.0, 0.468, -0.148), 0.025, 0.022, sides=14, mat=IRON, tint=(0.45, 0.42, 0.40), lods=NEAR)
    s.tube((0.0, 0.455, -0.140), (0.0, 0.475, -0.153), 0.028, sides=14, mat=IRON, tint=(0.56, 0.52, 0.48), lods=NEAR)
    # Relieve en X biselado en los costados.
    for sx in (-1, 1):
        s.beam((sx * 0.086, 0.08, -0.11), (sx * 0.086, 0.34, 0.11), 0.012, 0.022, PAINT, [c * 0.78 for c in tint], NEAR, bevel=0.004)
        s.beam((sx * 0.086, 0.08, 0.11), (sx * 0.086, 0.34, -0.11), 0.012, 0.022, PAINT, [c * 0.78 for c in tint], NEAR, bevel=0.004)
    if lying:
        s.pop()
        s.pop()
    s.pop()


def ammo_box(s, x, y, z, yaw=0.0, tint=(0.34, 0.40, 0.26), open_lid=False):
    """Caja metálica militar de munición biselada con broche y manija tubular."""
    s.push(x, y, z, yaw)
    with s.beveled(0.010):
        s.box((0, 0.10, 0), (0.16, 0.20, 0.32), PAINT, tint, NEAR, step=2)
        if open_lid:
            s.push(0, 0.20, 0.16, 0, -1.35)
            s.box((0, 0.018, -0.16), (0.175, 0.036, 0.34), PAINT, [c * 0.9 for c in tint], NEAR)
            s.pop()
        else:
            s.box((0, 0.205, 0), (0.175, 0.034, 0.335), PAINT, [c * 0.92 for c in tint], NEAR)
            s.tube((0, 0.232, -0.065), (0, 0.232, 0.065), 0.009, sides=10, mat=IRON, tint=(0.45, 0.44, 0.42), lods=NEAR)
            for dz in (-0.065, 0.065):
                s.tube((0, 0.215, dz), (0, 0.232, dz), 0.008, sides=8, mat=IRON, tint=(0.45, 0.44, 0.42), lods=NEAR)
        s.box((0, 0.145, -0.168), (0.045, 0.075, 0.018), IRON, (0.52, 0.48, 0.42), NEAR, bevel=0.005)
    s.pop()


def bucket(s, x, y, z, yaw=0.0, tint=(0.66, 0.68, 0.70), rag_tint=None):
    """Balde de chapa torneado (20 lados) con reborde enrollado, asa curva y trapo opcional."""
    s.push(x, y, z, yaw)
    lathe(s, [(0.01, 0.005), (0.114, 0.005), (0.150, 0.275), (0.156, 0.282), (0.150, 0.288), (0.144, 0.278)], PAINT, 20, tint, NEAR)
    lathe(s, [(0.144, 0.278), (0.108, 0.015), (0.01, 0.015)], IRON, 20, (0.32, 0.30, 0.28), NEAR, inside=True, smooth=False)
    # Asa apoyada hacia un costado.
    prev = Vector((-0.152, 0.274, 0))
    for i in range(1, 13):
        a = math.pi * i / 12
        q = Vector((-math.cos(a) * 0.158, 0.274 + math.sin(a) * 0.055, math.sin(a) * 0.145))
        s.tube(prev, q, 0.006, sides=8, mat=IRON, caps=False, lods=NEAR)
        prev = q
    if rag_tint:
        smooth_cloth(s, lambda u, v: (0.148 + 0.05 * v, 0.284 - 0.18 * v + 0.02 * math.sin(u * 6), (u - 0.5) * 0.15), 10, 8, mat=PACK, tint=rag_tint, lods=NEAR)
    s.pop()


def coffee_pot(s, x, y, z, yaw=0.0, tint=(0.24, 0.34, 0.44)):
    """Cafetera enlozada torneada (20 lados) con panza curva, pico en S, tapa y manija curva."""
    s.push(x, y, z, yaw)
    lathe(s, [(0.01, 0.0), (0.074, 0.0), (0.078, 0.03), (0.068, 0.10), (0.054, 0.165), (0.058, 0.174),
              (0.052, 0.180), (0.042, 0.194), (0.016, 0.200), (0.018, 0.214), (0.004, 0.218)], PAINT, 20, tint, NEAR)
    # Pico curvo.
    sp = [Vector((0.048, 0.085, 0)), Vector((0.078, 0.112, 0)), Vector((0.098, 0.148, 0)), Vector((0.112, 0.168, 0))]
    for (p0, r0), (p1, r1) in zip(zip(sp, (0.016, 0.013, 0.010, 0.008)), zip(sp[1:], (0.013, 0.010, 0.008, 0.008))):
        s.tube(p0, p1, r0, r1, sides=10, mat=PAINT, tint=tint, caps=False, lods=NEAR)
    # Manija curva.
    hp = [Vector((-0.054, 0.150, 0)), Vector((-0.098, 0.146, 0)), Vector((-0.112, 0.105, 0)), Vector((-0.106, 0.052, 0)), Vector((-0.066, 0.035, 0))]
    for p0, p1 in zip(hp, hp[1:]):
        s.tube(p0, p1, 0.008, sides=8, mat=IRON, tint=(0.35, 0.34, 0.34), caps=False, lods=NEAR)
    s.pop()


def bottle(s, x, y, z, h=0.26, r=0.038, tint=(0.26, 0.44, 0.22), lying=None):
    """Botella de vidrio torneada con hombros curvos y labio (16 lados)."""
    s.push(x, y + (0.0 if lying is None else r), z, lying or 0.0)
    if lying is not None:
        s.push(0, 0, 0, 0, math.pi / 2)
    lathe(s, [(0.004, 0.0), (r * 0.96, 0.0), (r, h * 0.06), (r, h * 0.56), (r * 0.88, h * 0.66),
              (r * 0.52, h * 0.76), (r * 0.40, h * 0.84), (r * 0.40, h * 0.95), (r * 0.46, h * 0.97), (r * 0.38, h)],
          "glass_dirty", 16, tint, NEAR)
    if lying is not None:
        s.pop()
    s.pop()


def tin_can(s, x, y, z, h=0.11, r=0.042, tint=(0.76, 0.72, 0.64), lying=None):
    """Lata de conserva con rebordes torneados (16 lados)."""
    s.push(x, y + (0.0 if lying is None else r), z, lying or 0.0)
    if lying is not None:
        s.push(0, 0, 0, 0, math.pi / 2)
    lathe(s, [(0.004, 0.0), (r * 1.03, 0.0), (r * 1.03, 0.006), (r, 0.008), (r, h - 0.008),
              (r * 1.03, h - 0.006), (r * 1.03, h), (0.004, h)], PAINT, 16, tint, NEAR)
    if lying is not None:
        s.pop()
    s.pop()


def stool(s, x, y, z, yaw=0.0, h=0.46):
    """Taburete rústico torneado: asiento redondo de 22 lados con canto biselado y patas redondas."""
    s.push(x, y, z, yaw)
    lathe(s, [(0.01, h - 0.042), (0.172, h - 0.042), (0.184, h - 0.032), (0.184, h - 0.010), (0.172, h), (0.01, h)],
          PLANK, 22, s.tint(0.10, 0.92), NEAR)
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        s.tube((math.cos(a) * 0.11, h - 0.03, math.sin(a) * 0.11), (math.cos(a) * 0.17, 0, math.sin(a) * 0.17), 0.022, 0.019, sides=12, mat=DARK, lods=NEAR)
    for i in range(4):
        a0, a1 = math.pi / 4 + i * math.pi / 2, math.pi / 4 + (i + 1) * math.pi / 2
        s.tube((math.cos(a0) * 0.15, h * 0.32, math.sin(a0) * 0.15), (math.cos(a1) * 0.15, h * 0.32, math.sin(a1) * 0.15), 0.014, sides=10, mat=DARK, lods=NEAR)
    s.pop()


def field_radio(s, x, y, z, yaw=0.0, lit=False):
    """Radio de campaña con carcasa biselada, cuadrante redondo (16 lados), perillas, rejilla, micrófono y antena."""
    s.push(x, y, z, yaw)
    olive = (0.38, 0.44, 0.32)
    s.box((0, 0.14, 0), (0.44, 0.28, 0.28), PAINT, olive, NEAR, step=2, bevel=0.018)
    s.box((0, 0.14, -0.144), (0.39, 0.23, 0.014), IRON, (0.28, 0.30, 0.26), NEAR, bevel=0.005)
    # Aro metálico + dial redondo.
    s.tube((-0.11, 0.175, -0.146), (-0.11, 0.175, -0.162), 0.058, sides=16, mat=IRON, tint=(0.45, 0.44, 0.42), lods=NEAR)
    s.tube((-0.11, 0.175, -0.150), (-0.11, 0.175, -0.164), 0.048, sides=16, mat="lamp_glow" if lit else "glass_dirty",
           tint=(1.0, 0.8, 0.45) if lit else (0.9, 0.95, 0.9), lods=NEAR)
    for k in range(4):
        s.box((0.09, 0.11 + k * 0.032, -0.152), (0.14, 0.012, 0.008), DARK, (0.14, 0.14, 0.14), NEAR, bevel=0.003)
    for k in range(4):
        s.tube((-0.15 + k * 0.095, 0.06, -0.148), (-0.15 + k * 0.095, 0.06, -0.178), 0.019, 0.016, sides=12, mat=DARK, tint=(0.18, 0.18, 0.18), lods=NEAR)
    s.tube((0.17, 0.28, 0.08), (0.20, 0.95, 0.12), 0.009, 0.004, sides=10, mat=IRON, tint=(0.75, 0.75, 0.78), lods=NEAR)
    s.box((0.29, 0.025, -0.02), (0.075, 0.045, 0.11), DARK, (0.20, 0.20, 0.22), NEAR, bevel=0.010)
    smooth_cable(s, (0.17, 0.06, -0.15), (0.27, 0.03, -0.06), 0.03, 0.007, 8, 8, DARK, (0.15, 0.15, 0.15))
    s.pop()


def storm_lantern(s, x, y, z, lit=True):
    """Farol a kerosene torneado (20 lados) con depósito, vidrio abombado, sombrerete, tubos laterales y asa."""
    s.push(x, y, z)
    red = (0.64, 0.22, 0.16)
    lathe(s, [(0.004, 0.0), (0.086, 0.0), (0.088, 0.018), (0.080, 0.055), (0.052, 0.074), (0.044, 0.082)], PAINT, 20, red, NEAR)
    lathe(s, [(0.038, 0.080), (0.056, 0.115), (0.058, 0.148), (0.044, 0.185), (0.036, 0.194)],
          "lamp_glow" if lit else "glass_dirty", 20, (1.0, 0.85, 0.55) if lit else (0.9, 0.92, 0.94), NEAR)
    lathe(s, [(0.038, 0.192), (0.068, 0.202), (0.060, 0.214), (0.034, 0.236), (0.024, 0.252), (0.004, 0.256)], PAINT, 20, red, NEAR)
    for sx in (-1, 1):
        pts = [Vector((sx * 0.074, 0.050, 0)), Vector((sx * 0.082, 0.110, 0)), Vector((sx * 0.078, 0.175, 0)), Vector((sx * 0.048, 0.220, 0))]
        for p0, p1 in zip(pts, pts[1:]):
            s.tube(p0, p1, 0.007, sides=8, mat=IRON, tint=(0.48, 0.44, 0.42), caps=False, lods=NEAR)
    # Asa superior curva.
    ap = [Vector((math.cos(a) * 0.074, 0.215 + math.sin(a) * 0.078, 0)) for a in [math.pi * i / 10 for i in range(11)]]
    for p0, p1 in zip(ap, ap[1:]):
        s.tube(p0, p1, 0.005, sides=6, mat=IRON, tint=(0.50, 0.48, 0.46), caps=False, lods=NEAR)
    s.pop()


def portable_generator(s, x, y, z, yaw=0.0):
    """Generador portátil en jaula tubular de 12 lados con motor, alternador de 20 lados, tanque biselado y ruedas torneadas."""
    s.push(x, y, z, yaw)
    yel = (0.76, 0.56, 0.18)
    blk = (0.20, 0.20, 0.22)
    w, h, d = 0.50, 0.66, 0.28
    # Jaula tubular redonda (12 lados).
    for sx in (-1, 1):
        for sz in (-1, 1):
            s.tube((sx * w, 0.08, sz * d), (sx * w, h, sz * d), 0.020, sides=12, mat=IRON, tint=(0.35, 0.34, 0.32), lods=BOTH)
    for yy in (0.08, h):
        for sz in (-1, 1):
            s.tube((-w, yy, sz * d), (w, yy, sz * d), 0.020, sides=12, mat=IRON, tint=(0.35, 0.34, 0.32), lods=BOTH if yy > 0.3 else NEAR)
        for sx in (-1, 1):
            s.tube((sx * w, yy, -d), (sx * w, yy, d), 0.020, sides=12, mat=IRON, tint=(0.35, 0.34, 0.32), lods=NEAR)
    # Motor, alternador cilíndrico suave y tanque estampado biselado.
    s.box((-0.14, 0.30, 0), (0.44, 0.34, 0.38), IRON, (0.42, 0.40, 0.38), BOTH, step=2, bevel=0.018)
    s.tube((0.08, 0.29, 0), (0.42, 0.29, 0), 0.16, sides=20, mat=PAINT, tint=yel, lods=BOTH)
    s.box((0.0, 0.56, 0), (0.76, 0.17, 0.44), PAINT, yel, BOTH, step=2, bevel=0.028)
    s.tube((0.20, 0.645, 0.08), (0.20, 0.688, 0.08), 0.036, sides=14, mat=IRON, tint=blk, lods=NEAR)
    # Escape y silenciador.
    s.box((-0.38, 0.44, 0.14), (0.22, 0.16, 0.14), IRON, (0.52, 0.38, 0.30), NEAR, bevel=0.016)
    s.tube((-0.44, 0.46, 0.18), (-0.56, 0.50, 0.24), 0.024, sides=12, mat=IRON, tint=(0.45, 0.35, 0.28), lods=NEAR)
    # Tablero de control biselado con relojes redondos.
    s.box((0.46, 0.42, -0.02), (0.04, 0.28, 0.38), IRON, (0.25, 0.25, 0.27), NEAR, bevel=0.008)
    for dz in (-0.09, 0.05):
        s.tube((0.48, 0.47, dz), (0.496, 0.47, dz), 0.034, sides=14, mat="glass_dirty", tint=(0.95, 0.95, 0.9), lods=NEAR)
    for dz in (-0.10, -0.02, 0.06):
        s.box((0.485, 0.35, dz), (0.02, 0.045, 0.045), PAINT, (0.75, 0.22, 0.18), NEAR, bevel=0.005)
    # Dos ruedas torneadas de perfil redondeado y patas con taco de goma.
    for sz in (-1, 1):
        s.push(-0.38, 0.13, sz * 0.355, 0, math.pi / 2)
        lathe(s, [(0.055, -0.034), (0.112, -0.038), (0.132, -0.022), (0.132, 0.022), (0.112, 0.038), (0.055, 0.034)], DARK, 20, blk, NEAR)
        lathe(s, [(0.004, -0.030), (0.058, -0.030), (0.058, 0.032), (0.004, 0.032)], PAINT, 16, yel, NEAR)
        s.pop()
        s.box((0.36, 0.04, sz * 0.24), (0.07, 0.08, 0.07), DARK, blk, NEAR, bevel=0.010)
    s.solid((0, 0.38, 0), (1.06, 0.76, 0.68))
    s.pop()


def tool_shovel(s, x, y, z, yaw=0.0, lean=0.18):
    """Pala apoyada con mango redondo (12 lados), empuñadura en D y hoja cóncava curva."""
    s.push(x, y, z, yaw, lean)
    s.tube((0, 0.24, 0), (0, 1.23, 0), 0.019, 0.020, sides=12, mat=PLANK, tint=(0.86, 0.76, 0.58), lods=NEAR)
    s.tube((-0.055, 1.29, 0), (0.055, 1.29, 0), 0.014, sides=10, mat=DARK, tint=(0.4, 0.36, 0.32), lods=NEAR)
    for sx in (-1, 1):
        s.tube((sx * 0.018, 1.21, 0), (sx * 0.055, 1.29, 0), 0.010, sides=8, mat=IRON, lods=NEAR)
    # Hoja curva cóncava en punta.
    def blade_fn(u, v):
        ux = (u - 0.5) * 2.0
        w = 0.115 * (1.0 - 0.55 * (1.0 - v) ** 1.8)
        zz = -0.026 * (1.0 - ux * ux) - 0.015 * (1.0 - v)
        return (ux * w, v * 0.26, zz)
    us, vs = [i / 8 for i in range(9)], [k / 6 for k in range(7)]
    surf(s, blade_fn, us, vs, IRON, (0.60, 0.56, 0.52), NEAR, lambda u, v, p: (u * 0.3, v * 0.3), flip=False, smooth=True)
    surf(s, lambda u, v: Vector(blade_fn(u, v)) + Vector((0, 0, 0.008)), us, vs, IRON, (0.50, 0.46, 0.42), NEAR, lambda u, v, p: (u * 0.3, v * 0.3), flip=True, smooth=True)
    s.pop()


def tool_pickaxe(s, x, y, z, yaw=0.0, lean=0.22):
    """Pico con mango redondo (12 lados) y cabeza curva biselada."""
    s.push(x, y, z, yaw, lean)
    s.tube((0, 0.0, 0), (0, 0.92, 0), 0.021, 0.026, sides=12, mat=PLANK, tint=(0.84, 0.72, 0.54), lods=NEAR)
    with s.beveled(0.008):
        s.beam((-0.28, 0.84, 0), (-0.12, 0.89, 0), 0.032, 0.038, IRON, (0.46, 0.44, 0.42), NEAR)
        s.beam((-0.12, 0.89, 0), (0.0, 0.90, 0), 0.044, 0.050, IRON, (0.46, 0.44, 0.42), NEAR)
        s.beam((0.0, 0.90, 0), (0.14, 0.88, 0), 0.050, 0.038, IRON, (0.46, 0.44, 0.42), NEAR)
        s.beam((0.14, 0.88, 0), (0.27, 0.83, 0), 0.056, 0.022, IRON, (0.46, 0.44, 0.42), NEAR)
    s.pop()


def tool_hammer(s, x, y, z, yaw=0.0, tilt=0.0):
    """Maza / martillo con mango redondo (12 lados) y cabeza biselada."""
    s.push(x, y, z, yaw, tilt)
    s.tube((0, 0.0, 0), (0, 0.52, 0), 0.017, sides=12, mat=PLANK, tint=(0.88, 0.76, 0.56), lods=NEAR)
    s.box((0, 0.50, 0), (0.17, 0.068, 0.062), IRON, (0.42, 0.40, 0.38), NEAR, bevel=0.010)
    s.pop()


def book_row(s, x, y, z, yaw=0.0, count=7):
    """Hilera de libros biselados de distintos tamaños."""
    s.push(x, y, z, yaw)
    palette = [(0.56, 0.22, 0.18), (0.22, 0.32, 0.46), (0.68, 0.58, 0.32), (0.26, 0.40, 0.28), (0.48, 0.34, 0.24), (0.76, 0.72, 0.60)]
    cx = 0.0
    for i in range(count):
        th = s.rng.uniform(0.024, 0.042)
        hi = s.rng.uniform(0.18, 0.26)
        dp = s.rng.uniform(0.14, 0.19)
        lean = 0.22 if i == count - 1 else s.rng.uniform(-0.04, 0.04)
        s.push(cx + th / 2 + (0.04 if i == count - 1 else 0.0), hi / 2, 0, 0, 0, lean)
        s.box((0, 0, 0), (th, hi, dp), "plaster_damp", palette[i % len(palette)], NEAR, bevel=0.005)
        s.pop()
        cx += th + 0.005
    s.pop()


def rustic_sign(s, x, z, yaw=0.0, text="VIGIA"):
    """Cartel rústico de madera con poste redondo (18 lados), tablero biselado, flecha y letras en relieve."""
    s.push(x, 0, z, yaw)
    round_log(s, (0.0, -0.15, 0.0), (0.04, 1.82, -0.03), 0.068, sides=18, lods=BOTH, rows=3, caps=(False, True))
    round_log(s, (0.02, 0.45, 0.0), (0.46, 0.0, 0.05), 0.042, sides=14, lods=NEAR, rows=2, caps=(False, False))
    stone(s, (-0.12, 0.08, 0.05), (0.28, 0.18, 0.24), "rock_quarry", cuts=3, lods=NEAR)
    s.push(0.02, 1.44, -0.075, 0, 0, -0.04)
    with s.beveled(0.010):
        for dy in (-0.12, 0.12):
            s.box((0.0, dy, 0.0), (1.18, 0.22, 0.038), DARK, (0.58, 0.50, 0.40), BOTH, step=2)
        s.beam((-0.58, 0.20, 0.0), (-0.82, 0.0, 0.0), 0.038, 0.10, DARK, (0.55, 0.48, 0.38), BOTH)
        s.beam((-0.58, -0.20, 0.0), (-0.82, 0.0, 0.0), 0.038, 0.10, DARK, (0.55, 0.48, 0.38), BOTH)
        for sx in (-0.42, 0.42):
            s.box((sx, 0.0, 0.024), (0.04, 0.44, 0.015), IRON, (0.5, 0.46, 0.42), NEAR, bevel=0.004)
        high, wide, pitch = 0.24, 0.14, 0.19
        x0 = -pitch * (len(text) - 1) / 2 - wide / 2
        for i, ch in enumerate(text):
            for ax, ay, bx, by in STROKES.get(ch, ()):
                p0 = Vector((-(x0 + i * pitch + ax * wide), (ay - 0.5) * high, -0.027))
                p1 = Vector((-(x0 + i * pitch + bx * wide), (by - 0.5) * high, -0.027))
                s.beam(p0, p1, 0.030, 0.016, "plaster_damp", (0.98, 0.93, 0.76), NEAR, bevel=0.004)
    s.pop()
    s.pop()


def window_dressing(s, a, b, y0, y1, out_dir, shutter_left=False, shutter_right=False, curtain=False, board=False):
    """Alféizar, goterón, postigos biselados, cortina de tela fina con pliegues suaves y anillas, o tabla clavada."""
    a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
    d = b - a
    L = d.length
    du = d / L
    out = Vector((out_dir[0], 0, out_dir[1])).normalized()
    mid = (a + b) / 2
    yaw = math.atan2(-du.z, du.x)
    with s.beveled(0.010):
        s.push(mid.x, y0 - 0.025, mid.z, yaw)
        s.box((0, 0, 0), (L + 0.22, 0.055, 0.19), DARK, s.tint(0.08, 0.86), NEAR, step=2)
        s.box((0, y1 - y0 + 0.065, 0), (L + 0.26, 0.065, 0.17), DARK, s.tint(0.08, 0.82), NEAR, step=2)
        s.pop()
        h = y1 - y0
        out_sign = 1.0 if out.dot(Vector((du.z, 0, -du.x))) > 0 else -1.0
        if shutter_left:
            p = a + out * 0.085
            s.push(p.x, y0, p.z, yaw + out_sign * 0.22, roll=0.04)
            # Postigo de 3 tablas biseladas.
            for k in range(3):
                s.box((-0.09 - k * 0.148, h / 2, 0), (0.140, h - 0.04, 0.032), PLANK, s.tint(0.10, 0.78), NEAR, step=2, bevel=0.006)
            for yy in (0.18, h - 0.18):
                s.box((-0.24, yy, out_sign * 0.022), (0.42, 0.055, 0.014), IRON, (0.45, 0.42, 0.40), NEAR, bevel=0.004)
            s.pop()
        if shutter_right:
            p = b + out * 0.085
            s.push(p.x, y0, p.z, yaw - out_sign * 0.22, roll=-0.06)
            for k in range(3):
                s.box((0.09 + k * 0.148, h / 2, 0), (0.140, h - 0.04, 0.032), PLANK, s.tint(0.10, 0.76), NEAR, step=2, bevel=0.006)
            for yy in (0.18, h - 0.18):
                s.box((0.24, yy, out_sign * 0.022), (0.42, 0.055, 0.014), IRON, (0.45, 0.42, 0.40), NEAR, bevel=0.004)
            s.pop()
        if board:
            p0 = a + du * (L * 0.08) + out * 0.07 + Vector((0, y0 + h * 0.22, 0))
            p1 = a + du * (L * 0.92) + out * 0.07 + Vector((0, y0 + h * 0.64, 0))
            s.beam(p0, p1, 0.028, 0.15, PLANK, (0.92, 0.84, 0.68), NEAR, bevel=0.007)
    if curtain:
        inside = -out * 0.075
        s.tube(a + inside + Vector((0, y1 - 0.02, 0)), b + inside + Vector((0, y1 - 0.02, 0)), 0.011, sides=12, mat=IRON, lods=NEAR)
        for k in range(5):
            rp = a + du * (L * (0.05 + 0.32 * k / 4)) + inside + Vector((0, y1 - 0.02, 0))
            s.tube(rp - du * 0.007, rp + du * 0.007, 0.018, sides=10, mat=IRON, tint=(0.52, 0.48, 0.42), lods=NEAR)
        smooth_cloth(
            s,
            lambda u, v: (
                a + du * (L * (0.04 + 0.34 * u))
                + inside * (1.0 + 0.42 * math.sin(u * 19.0) * (0.25 + 0.75 * v))
                + Vector((0, lerp(y1 - 0.03, y0 + 0.05, v) - 0.03 * math.sin(u * 9.0), 0))
            ),
            18, 10, mat=PACK, tint=(0.74, 0.68, 0.56), lods=NEAR, uv_scale=1.6,
        )


def round_rivet(s, a, b, r=0.016, head_r=0.024, sides=12, tint=(0.60, 0.55, 0.50)):
    """Bulón pasante redondo con tuerca/cabeza en ambos extremos."""
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    s.tube(a, b, r, sides=sides, mat=IRON, tint=tint, lods=NEAR)
    s.tube(a - d * 0.012, a + d * 0.014, head_r, sides=sides, mat=IRON, tint=[c * 0.92 for c in tint], lods=NEAR)
    s.tube(b - d * 0.014, b + d * 0.012, head_r, sides=sides, mat=IRON, tint=[c * 0.92 for c in tint], lods=NEAR)


# --- Torre: patas, anillos y cruces -----------------------------------------------------------------------------------------
s.chunk("c00")
with s.beveled(0.022):
    for sx in (-1, 1):
        for sz in (-1, 1):
            cuts = (-0.3, LEVEL, LEVEL * 2, LEVEL * 3, FLOOR - 0.22)
            for y0, y1 in zip(cuts, cuts[1:]):
                s.beam((sx * half(y0), y0, sz * half(y0)), (sx * half(y1), y1, sz * half(y1)), 0.27, 0.27, DARK, s.tint(0.08, 1.0))
                m = (max(y0, 0) + y1) / 2
                s.solid((sx * half(m), m, sz * half(m)), (0.34, y1 - max(y0, 0), 0.34))
            s.box((sx * FOOT, 0.14, sz * FOOT), (0.66, 0.46, 0.66), "concrete_mossy", lods=BOTH, step=2, bevel=0.032)
            s.solid((sx * FOOT, 0.18, sz * FOOT), (0.66, 0.36, 0.66))
with s.beveled(0.016):
    for face in range(4):
        s.push(yaw=face * math.pi / 2)
        for k in range(1, 5):
            y = LEVEL * k - (0.30 if k < 4 else 0.24)
            h = half(y)
            s.beam((-h - 0.3, y, -h - 0.02), (h + 0.3, y, -h - 0.02), 0.13, 0.22, DARK, s.tint(0.08, 0.95))
        for lo, hi in ((0.35, LEVEL * 2 - 0.45), (LEVEL * 2 - 0.15, FLOOR - 0.45)):
            a, b = half(lo), half(hi)
            for e in (-1, 1):
                q = 0.16 * e - 0.02
                s.beam((-e * a, lo, -a + q), (e * b, hi, -b + q), 0.07, 0.17, DARK, s.tint(0.08, 0.9))
                if lo > 1:
                    continue
                for i in range(4):
                    y = lo + 0.24 + i * 0.44
                    t = (y - lo) / (hi - lo)
                    s.solid((lerp(-e * a, e * b, t), y, lerp(-a, -b, t) + q), (0.62, 0.46, 0.12))
            round_rivet(s, (0, (lo + hi) / 2 + 0.03, -(a + b) / 2 - 0.24), (0, (lo + hi) / 2 + 0.03, -(a + b) / 2 + 0.24), 0.042, 0.060, sides=14)
        s.pop()

with s.aside(155801):
    # Zapatas escalonadas biseladas con placas metálicas, escuadras y pernos redondos con arandela.
    for sx in (-1, 1):
        for sz in (-1, 1):
            fx, fz = sx * FOOT, sz * FOOT
            s.box((fx, 0.07, fz), (0.86, 0.16, 0.86), "concrete_mossy", s.tint(0.08, 0.86), NEAR, step=2, bevel=0.028)
            s.box((fx, 0.385, fz), (0.72, 0.05, 0.72), "concrete_worn", s.tint(0.06, 0.92), NEAR, step=2, bevel=0.014)
            s.box((fx, 0.422, fz), (0.48, 0.028, 0.48), IRON, (0.46, 0.42, 0.38), NEAR, bevel=0.008)
            for ox in (-0.18, 0.18):
                for oz in (-0.18, 0.18):
                    s.tube((fx + ox, 0.43, fz + oz), (fx + ox, 0.444, fz + oz), 0.034, sides=12, mat=IRON, tint=(0.48, 0.44, 0.40), lods=NEAR)
                    s.tube((fx + ox, 0.44, fz + oz), (fx + ox, 0.488, fz + oz), 0.022, sides=12, mat=IRON, tint=(0.56, 0.50, 0.44), lods=NEAR)
            for side in (-1, 1):
                s.box((fx + side * 0.15, 0.58, fz), (0.026, 0.32, 0.16), IRON, (0.48, 0.44, 0.40), NEAR, bevel=0.006)
                s.box((fx, 0.58, fz + side * 0.15), (0.16, 0.32, 0.026), IRON, (0.48, 0.44, 0.40), NEAR, bevel=0.006)
            for by in (0.51, 0.66):
                round_rivet(s, (fx - 0.185, by, fz), (fx + 0.185, by, fz), 0.016, 0.026, sides=12)
                round_rivet(s, (fx, by, fz - 0.185), (fx, by, fz + 0.185), 0.016, 0.026, sides=12)
    # Flejes metálicos biselados con bulones redondos en cada nivel.
    for k in range(1, 5):
        y = LEVEL * k - (0.30 if k < 4 else 0.24)
        h = half(y)
        for sx in (-1, 1):
            for sz in (-1, 1):
                px, pz = sx * h, sz * h
                s.box((px, y, pz), (0.33, 0.12, 0.33), IRON, (0.44, 0.40, 0.38), NEAR, bevel=0.010)
                for dy in (-0.032, 0.032):
                    round_rivet(s, (px - 0.185, y + dy, pz), (px + 0.185, y + dy, pz), 0.013, 0.021, sides=12)
                    round_rivet(s, (px, y + dy, pz - 0.185), (px, y + dy, pz + 0.185), 0.013, 0.021, sides=12)
    # Cruces reparadas con tablas biseladas y chapas remachadas.
    with s.beveled(0.010):
        for face, lo, hi, e, kind in ((0, 0.35, LEVEL * 2 - 0.45, 1, "board"), (1, LEVEL * 2 - 0.15, FLOOR - 0.45, -1, "tin"), (2, 0.35, LEVEL * 2 - 0.45, -1, "board")):
            s.push(yaw=face * math.pi / 2)
            a, b = half(lo), half(hi)
            q = 0.16 * e - 0.02
            p0 = Vector((-e * a, lo, -a + q))
            p1 = Vector((e * b, hi, -b + q))
            pa, pb = p0.lerp(p1, 0.26), p0.lerp(p1, 0.60)
            if kind == "board":
                s.beam(pa + Vector((0, 0, -0.055)), pb + Vector((0, 0, -0.055)), 0.04, 0.19, PLANK, (0.95, 0.86, 0.68), NEAR)
                for t in (0.31, 0.43, 0.55):
                    pm = p0.lerp(p1, t)
                    s.box((pm.x, pm.y, pm.z - 0.015), (0.06, 0.21, 0.16), IRON, (0.48, 0.42, 0.38), NEAR, bevel=0.008)
            else:
                s.beam(pa, pb, 0.12, 0.21, "corrugated_grey", (0.72, 0.70, 0.66), NEAR)
                for t in (0.30, 0.56):
                    pm = p0.lerp(p1, t)
                    round_rivet(s, (pm.x, pm.y, pm.z - 0.10), (pm.x, pm.y, pm.z + 0.10), 0.015, 0.024, sides=12)
            s.pop()
    # Escalera metálica de mantenimiento con tubos redondos (12 / 10 lados).
    lx0, lx1 = -1.96, -1.60
    ly0, ly1 = 0.18, FLOOR - 0.18
    for dx in (-0.20, 0.20):
        s.tube((lx0 + dx, ly0, -half(ly0) - 0.18), (lx1 + dx, ly1, -half(ly1) - 0.18), 0.022, sides=12, mat=IRON, tint=(0.44, 0.42, 0.40), lods=BOTH)
    steps_n = 26
    for i in range(steps_n):
        t = (i + 0.5) / steps_n
        yy = lerp(ly0, ly1, t)
        xx = lerp(lx0, lx1, t)
        zz = -half(yy) - 0.18
        s.tube((xx - 0.20, yy, zz), (xx + 0.20, yy, zz), 0.013, sides=10, mat=IRON, tint=(0.54, 0.50, 0.46), lods=NEAR)
    for k in range(1, 5):
        yy = LEVEL * k - (0.30 if k < 4 else 0.24)
        t = (yy - ly0) / (ly1 - ly0)
        xx = lerp(lx0, lx1, t)
        for dx in (-0.20, 0.20):
            s.beam((xx + dx, yy, -half(yy) - 0.18), (xx + dx, yy, -half(yy) - 0.02), 0.03, 0.04, IRON, lods=NEAR, bevel=0.006)
    # Cañería eléctrica redonda (14 lados) y cajas biseladas.
    p_bot = Vector((FOOT + 0.16, 0.25, -FOOT - 0.04))
    p_top = Vector((HEAD + 0.16, FLOOR - 0.22, -HEAD - 0.04))
    s.tube(p_bot, p_top, 0.024, sides=14, mat=IRON, tint=(0.36, 0.38, 0.40), lods=BOTH)
    for i in range(8):
        pm = p_bot.lerp(p_top, (i + 0.5) / 8)
        s.box((pm.x - 0.02, pm.y, pm.z + 0.01), (0.09, 0.035, 0.07), IRON, (0.50, 0.46, 0.42), NEAR, bevel=0.006)
    pm_box = p_bot.lerp(p_top, 0.115)
    s.box((pm_box.x + 0.04, pm_box.y, pm_box.z), (0.14, 0.26, 0.20), PAINT, (0.52, 0.54, 0.50), NEAR, bevel=0.012)
    s.tube(p_top, (2.22, FLOOR - 0.18, -2.46), 0.022, sides=12, mat=IRON, tint=(0.36, 0.38, 0.40), lods=NEAR)
    s.tube((2.22, FLOOR - 0.18, -2.46), (2.22, FLOOR + 1.48, -2.46), 0.022, sides=12, mat=IRON, tint=(0.36, 0.38, 0.40), lods=NEAR)
    s.box((2.22, FLOOR + 1.56, -2.47), (0.24, 0.32, 0.12), PAINT, (0.48, 0.50, 0.46), NEAR, bevel=0.012)
    smooth_cable(s, (pm_box.x, pm_box.y + 0.10, pm_box.z), (1.1, 2.47, -3.45), 0.28, 0.010, 10, 8, DARK, (0.16, 0.16, 0.18))
    smooth_cable(s, (2.10, FLOOR + 1.60, -2.47), (-2.38, FLOOR + 2.25, -2.47), 0.14, 0.010, 10, 8, DARK, (0.16, 0.16, 0.18))
    smooth_cable(s, (-2.42, FLOOR + 0.55, -2.42), (-3.02, FLOOR + 0.95, -3.02), 0.12, 0.011, 8, 8, DARK, (0.16, 0.16, 0.18))
    # Tensores de acero con tensores roscados redondos y bloques de hormigón biselados.
    ty = LEVEL * 3 - 0.30
    th = half(ty)
    for top_p, anc_p in (
        ((th, ty, -th), (6.75, 0.16, -4.55)),
        ((-th, ty, -th), (-7.15, 0.16, -1.55)),
        ((-th, ty, th), (-6.25, 0.16, 5.55)),
        ((th, ty, th), (6.85, 0.16, 2.15)),
    ):
        a, b = Vector(top_p), Vector(anc_p)
        smooth_cable(s, a, b, 0.08, 0.011, 8, 8, IRON, (0.42, 0.42, 0.44), lods=BOTH)
        t0, t1 = b.lerp(a, 0.06), b.lerp(a, 0.14)
        s.tube(t0, t1, 0.026, sides=12, mat=IRON, tint=(0.56, 0.52, 0.48), lods=NEAR)
        s.box((anc_p[0], 0.10, anc_p[2]), (0.34, 0.24, 0.34), "concrete_mossy", s.tint(0.08, 0.85), NEAR, bevel=0.024)
        s.tube((anc_p[0], -0.10, anc_p[2]), b + (b - a).normalized() * 0.25, 0.026, sides=12, mat=IRON, tint=(0.48, 0.44, 0.40), lods=NEAR)

# --- Escalera: cuatro tramos ida y vuelta, con descansos biselados ----------------------------------------------------------
s.chunk("c01")
LANE = (0.575, 1.725)
with s.beveled(0.012):
    for k in range(4):
        left = k % 2 == 0
        s_yaw = math.pi / 2 if left else -math.pi / 2
        x0 = 1.05 if left else -1.05
        stairs(s, x0, LEVEL * k, LANE[k % 2], s_yaw, N, RISE, RUN, 1.06, rails=(1, 1))
        if k == 3:
            break
        y = LEVEL * (k + 1)
        a, b = (-2.12, -1.05) if left else (1.05, 2.12)
        deck(s, a, b, 0.0, 2.28, y, along="z", solid=0.2)
        for z in (0.02, 2.26):
            s.beam((a, y - 0.12, z), (b, y - 0.12, z), 0.08, 0.14, DARK)
        for x in (a + 0.05, b - 0.05):
            s.beam((x, y - 0.22, -half(y)), (x, y - 0.22, half(y)), 0.09, 0.16, DARK, lods=BOTH)
        out = a if left else b
        rail(s, [(out, 0.02), (out, 2.28)], y)
        inner = b if left else a
        rail(s, [(out, 0.02), (inner, 0.02)], y, gap=2)
        rail(s, [(out, 2.28), (inner, 2.28)], y, gap=2)

# --- Piso de arriba: cabina y balcón, con tablas, vigas y barandas biseladas ------------------------------------------------
s.chunk("c02")
WIDE = 3.62
HATCH = (-1.52, 1.05, 1.12, 2.30)
GAP = (2.46, WIDE, -1.35, 0.35)
CORNER = (-WIDE, -1.1, 2.46, WIDE)
SIDE = (-WIDE, -2.46, 0.9, 2.46)
with s.beveled(0.011):
    deck(s, -WIDE, WIDE, -WIDE, WIDE, FLOOR, along="x", holes=(HATCH, GAP, CORNER, SIDE), solid=0.2, base=0.92)
    for i in range(9):
        x = -WIDE + 0.12 + (2 * WIDE - 0.24) * i / 8
        z1 = 2.4 if x < -1.1 else WIDE
        if -1.6 < x < 1.1:
            for a, b in ((-WIDE, 1.08), (2.34, z1)):
                s.beam((x, FLOOR - 0.14, a), (x, FLOOR - 0.14, b), 0.09, 0.17, DARK, lods=BOTH)
        else:
            s.beam((x, FLOOR - 0.14, -WIDE), (x, FLOOR - 0.14, z1 if x > -2.5 else 0.9), 0.09, 0.17, DARK, lods=BOTH)
    s.beam((2.94, FLOOR - 0.005, -1.75), (2.98, FLOOR + 0.0, 0.75), 0.40, 0.05, PLANK, (1.0, 0.92, 0.78))
    s.solid((2.96, FLOOR - 0.03, -0.5), (0.40, 0.10, 2.5))
    s.beam((-3.3, FLOOR - 0.1, 0.9), (-3.15, FLOOR - 1.2, 1.35), 0.2, 0.05, PLANK, lods=NEAR)
    s.beam((-1.2, FLOOR - 0.05, 2.9), (-1.7, FLOOR - 0.9, 3.0), 0.2, 0.05, PLANK, lods=NEAR)
    for face in range(4):
        s.push(yaw=face * math.pi / 2)
        for x in (-HEAD, HEAD):
            s.beam((x, FLOOR - 1.35, -half(FLOOR - 1.35)), (x, FLOOR - 0.24, -WIDE + 0.12), 0.11, 0.13, DARK)
        s.pop()
    E = WIDE - 0.06
    rail(s, [(-E, 0.85), (-E, -E), (E, -E), (E, -1.4)], FLOOR, mids=2)
    rail(s, [(E, 0.4), (E, E), (-1.05, E)], FLOOR, mids=2)
    s.beam((E, FLOOR + 0.95, -1.4), (E - 0.15, FLOOR + 0.1, -0.6), 0.07, 0.07, DARK, lods=NEAR)
    rail(s, [(1.0, 1.08), (-1.56, 1.08), (-1.56, 2.30)], FLOOR, high=0.95)

with s.aside(155802):
    with s.beveled(0.008):
        for x in (-3.25, -2.75, -1.95, -1.45, -0.55, 0.15, 0.95, 2.15, 3.05):
            if abs(x - (-1.45)) < 0.05:
                s.beam((x, FLOOR + 0.04, -E), (x + 0.08, FLOOR + 0.62, -E - 0.18), 0.035, 0.035, PLANK, s.tint(0.12, 0.88), NEAR)
            else:
                s.beam((x, FLOOR + 0.04, -E), (x, FLOOR + 0.96, -E), 0.034, 0.034, PLANK, s.tint(0.12, 0.84), NEAR)
        for z in (-3.05, -2.45, -1.75, -0.85, -0.15, 0.45):
            s.beam((-E, FLOOR + 0.04, z), (-E, FLOOR + 0.96, z), 0.034, 0.034, PLANK, s.tint(0.12, 0.84), NEAR)
        s.beam((E - 0.03, FLOOR + 0.92, -1.95), (E - 0.03, FLOOR + 0.96, -1.22), 0.03, 0.10, PLANK, (0.94, 0.86, 0.70), NEAR)
    # Lona colgada sobre la baranda frontal izquierda (grilla alta 20x12 y tela `PACK`).
    smooth_cloth(
        s,
        lambda u, v: (
            lerp(-2.35, -0.85, u),
            FLOOR + 1.03 - 0.78 * v + 0.04 * math.sin(u * 9.0) * v,
            -E - 0.05 - 0.10 * math.sin(v * 3.1) - 0.04 * math.cos(u * 10.0) * v,
        ),
        20, 12, mat=PACK, tint=(0.44, 0.48, 0.34), lods=BOTH, uv_scale=1.5,
    )
    ammo_box(s, -1.85, FLOOR, -2.68, 0.18)
    ammo_box(s, -1.52, FLOOR, -2.72, -0.12, tint=(0.30, 0.36, 0.24))
    ammo_box(s, -1.70, FLOOR + 0.22, -2.70, 0.08, open_lid=True)
    jerrycan(s, -2.62, FLOOR, -2.72, 0.28, tint=(0.64, 0.20, 0.16))
    jerrycan(s, -2.92, FLOOR, -2.64, -0.35, tint=(0.38, 0.44, 0.30))
    bucket(s, -2.95, FLOOR, -1.55, 0.8, rag_tint=(0.62, 0.28, 0.24))
    stool(s, -2.92, FLOOR, -2.12, 0.4)
    tin_can(s, -2.92, FLOOR + 0.46, -2.12, 0.10, 0.036, (0.76, 0.74, 0.66))
    bottle(s, -2.84, FLOOR + 0.46, -2.18, 0.23, 0.032, (0.44, 0.28, 0.16))
    smooth_coil(s, -3.02, FLOOR, -0.25, 0.26, 3, thick=0.022)
    s.beam((-E + 0.04, FLOOR + 0.88, -0.72), (-E + 0.04, FLOOR + 0.88, -0.38), 0.045, 0.045, DARK, lods=NEAR, bevel=0.008)

# --- Cabina y techo acanalado real ------------------------------------------------------------------------------------------
s.chunk("c03")
C, TOP = 2.4, FLOOR + 2.55
RIDGE = TOP + 1.15
front = [(0.5, FLOOR + 1.0, 2.7, FLOOR + 2.0), (3.35, FLOOR, 4.35, FLOOR + 2.1)]
wide = [(0.6, FLOOR + 1.0, 2.2, FLOOR + 2.0), (2.6, FLOOR + 1.0, 4.2, FLOOR + 2.0)]
with s.beveled(0.009):
    plank_wall(s, (-C, -C), (C, -C), FLOOR, TOP, front, base=OXIDE)
    plank_wall(s, (-C, C), (C, C), FLOOR, TOP, [(1.2, FLOOR + 1.1, 3.6, FLOOR + 2.0)], base=OXIDE, missing=0.03)
    gable = lambda x: TOP + 1.08 * (1 - abs(x - C) / C)
    plank_wall(s, (-C, -C), (-C, C), FLOOR, TOP, wide, top=gable, base=OXIDE)
    plank_wall(s, (C, -C), (C, C), FLOOR, TOP, wide, top=gable, base=OXIDE)
    s.window((-C + 0.5, -C), (-C + 2.7, -C), FLOOR + 1.0, FLOOR + 2.0, cols=4, broken=0.5)
    s.window((-C + 1.2, C), (-C + 3.6, C), FLOOR + 1.1, FLOOR + 2.0, cols=4, broken=0.6)
    for x in (-C, C):
        for a, b in ((0.6, 2.2), (2.6, 4.2)):
            s.window((x, -C + a), (x, -C + b), FLOOR + 1.0, FLOOR + 2.0, cols=3, broken=0.55)
    s.plank_door((-C + 3.38, -C - 0.02), 0.94, 2.04, 1.95 + math.pi / 2 - 0.25, y=FLOOR, solid=True)
    for sx in (-1, 1):
        for sz in (-1, 1):
            s.box((sx * C, FLOOR + 1.2, sz * C), (0.16, 2.4, 0.16), DARK, lods=BOTH, step=3, bevel=0.016)
    OVER = 3.80
    fall = (RIDGE - TOP) / C
    for i in range(7):
        x = -3.4 + 6.8 * i / 6
        for e in (-1, 1):
            s.beam((x, RIDGE - 0.02, 0), (x, RIDGE - fall * OVER - 0.02, e * OVER), 0.07, 0.13, DARK, lods=BOTH if i in (0, 3, 6) else NEAR, bevel=0.012)
    for e in (-1, 1):
        for t in (0.12, 0.45, 0.78, 0.98):
            s.beam((-3.55, RIDGE + 0.07 - fall * OVER * t, e * OVER * t), (3.55, RIDGE + 0.07 - fall * OVER * t, e * OVER * t), 0.06, 0.06, DARK, lods=NEAR, bevel=0.010)
        smooth_tin_roof(s, (-3.6, RIDGE + 0.12, 0), (7.2, 0, 0), (0, -fall * OVER, e * OVER), rust=0.7, length=2.2, skip=((6, 1),) if e > 0 else ((1, 1),))
    for i in range(4):
        x = -3.65 + 1.82 * i
        for e in (-1, 1):
            smooth_tin(s, (x, RIDGE + 0.19, 0), (0, -0.10, e * 0.22), (1.88, 0, 0), "corrugated_grey", s.tint(0.1, 0.8))
for k in range(4):
    t = (k + 0.5) / 4
    y = lerp(RIDGE, RIDGE - fall * OVER, t) - 0.2 / 2 + 0.05
    w = OVER / 4 + 0.03
    for e in (-1, 1):
        z = e * OVER * t
        if k < 2:
            s.solid((0, y, z), (7.2, 0.2, w))
        else:
            gap = (1.24, 2.00) if e > 0 else (-2.76, -2.00)
            for x0, x1 in ((-3.6, gap[0]), (gap[1], 3.6)):
                s.solid(((x0 + x1) / 2, y, z), (x1 - x0, 0.2, w))

with s.aside(155803):
    window_dressing(s, (-C + 0.5, -C), (-C + 2.7, -C), FLOOR + 1.0, FLOOR + 2.0, (0, -1), shutter_left=True, curtain=True)
    window_dressing(s, (-C + 1.2, C), (-C + 3.6, C), FLOOR + 1.1, FLOOR + 2.0, (0, 1), shutter_right=True, curtain=True, board=True)
    window_dressing(s, (-C, -C + 0.6), (-C, -C + 2.2), FLOOR + 1.0, FLOOR + 2.0, (-1, 0), shutter_left=True)
    window_dressing(s, (-C, -C + 2.6), (-C, -C + 4.2), FLOOR + 1.0, FLOOR + 2.0, (-1, 0), curtain=True, board=True)
    window_dressing(s, (C, -C + 0.6), (C, -C + 2.2), FLOOR + 1.0, FLOOR + 2.0, (1, 0), shutter_right=True)
    window_dressing(s, (C, -C + 2.6), (C, -C + 4.2), FLOOR + 1.0, FLOOR + 2.0, (1, 0), curtain=True)
    with s.beveled(0.006):
        s.box((-C + 3.85, FLOOR + 0.015, -C), (1.02, 0.03, 0.16), IRON, (0.48, 0.44, 0.40), NEAR)
        s.push(-C + 3.38, FLOOR, -C - 0.02, 1.95 + math.pi / 2 - 0.25)
        for hy in (0.32, 1.68):
            s.box((0.20, hy, -0.022), (0.38, 0.055, 0.016), IRON, (0.40, 0.36, 0.34), NEAR)
            s.tube((0.01, hy - 0.045, -0.026), (0.01, hy + 0.045, -0.026), 0.014, sides=12, mat=IRON, lods=NEAR)
        s.box((0.84, 1.02, -0.024), (0.14, 0.045, 0.018), IRON, (0.44, 0.40, 0.36), NEAR)
        s.box((0.88, 0.96, -0.038), (0.045, 0.062, 0.024), IRON, (0.58, 0.50, 0.34), NEAR)
        s.box((0.84, 1.00, 0.032), (0.03, 0.14, 0.045), IRON, (0.46, 0.42, 0.38), NEAR)
        s.pop()
    for px, e, sx_len, z0_t, z1_t in ((0.25, -1, 1.15, 0.22, 0.62), (-1.95, 1, 1.25, 0.35, 0.78)):
        p0 = Vector((px, RIDGE + 0.20 - fall * OVER * z0_t, e * OVER * z0_t))
        down = Vector((0.04, -fall * OVER * (z1_t - z0_t), e * OVER * (z1_t - z0_t)))
        smooth_tin(s, p0, (sx_len, 0, 0.03), down, "corrugated_grey", (0.76, 0.74, 0.70), NEAR)
        s.beam(p0 + Vector((-0.05, 0.04, 0)) + down * 0.5, p0 + Vector((sx_len + 0.05, 0.04, 0.03)) + down * 0.5, 0.06, 0.04, PLANK, (0.86, 0.78, 0.62), NEAR, bevel=0.008)
    # Canaleta semicircular real y bajada pluvial de 14 lados.
    gy = RIDGE - fall * OVER - 0.02
    gz = -OVER - 0.05
    def gutter_fn(u, v):
        ang = lerp(-math.pi, 0.0, u)
        return (lerp(-3.58, 3.58, v), gy + 0.032 + math.sin(ang) * 0.058, gz + math.cos(ang) * 0.058)
    surf(s, gutter_fn, [i / 10 for i in range(11)], [k / 8 for k in range(9)], IRON, (0.50, 0.48, 0.46), NEAR, lambda u, v, p: (p.x * UV, u * 0.2), flip=False, smooth=True)
    surf(s, lambda u, v: Vector(gutter_fn(u, v)) + Vector((0, 0.007, 0)), [i / 10 for i in range(11)], [k / 8 for k in range(9)], IRON, (0.42, 0.40, 0.38), NEAR, lambda u, v, p: (p.x * UV, u * 0.2), flip=True, smooth=True)
    s.box((0.0, gy - 0.02, gz), (7.15, 0.06, 0.11), IRON, (0.50, 0.48, 0.46), FAR, step=3)
    for i in range(9):
        gx = -3.4 + 6.8 * i / 8
        s.box((gx, gy + 0.01, gz + 0.04), (0.024, 0.09, 0.14), IRON, (0.42, 0.40, 0.38), NEAR, bevel=0.005)
    s.tube((-3.52, gy - 0.03, gz), (-3.56, FLOOR - 0.18, -3.66), 0.040, sides=14, mat=IRON, tint=(0.48, 0.46, 0.44), lods=NEAR)
    s.tube((-3.56, FLOOR - 0.18, -3.66), (-2.62, FLOOR - 0.72, -2.62), 0.040, sides=14, mat=IRON, tint=(0.48, 0.46, 0.44), lods=NEAR)
    s.tube((-2.62, FLOOR - 0.72, -2.62), (-3.16, 0.45, -3.16), 0.040, sides=14, mat=IRON, tint=(0.48, 0.46, 0.44), lods=NEAR)
    s.tube((-3.16, 0.45, -3.16), (-3.32, 0.30, -3.32), 0.040, sides=14, mat=IRON, tint=(0.48, 0.46, 0.44), lods=NEAR)
    # Pararrayos torneado (12 lados) con base, puntas cónicas y cable.
    s.tube((-2.35, RIDGE + 0.02, 0.0), (-2.35, RIDGE + 0.18, 0.0), 0.055, 0.026, sides=12, mat=IRON, tint=(0.46, 0.42, 0.38), lods=NEAR)
    s.tube((-2.35, RIDGE + 0.05, 0.0), (-2.35, RIDGE + 1.48, 0.0), 0.022, 0.006, sides=12, mat=IRON, tint=(0.56, 0.46, 0.36), lods=BOTH)
    for a in (0.0, 2.1, 4.2):
        s.tube((-2.35, RIDGE + 1.25, 0.0), (-2.35 + math.cos(a) * 0.16, RIDGE + 1.46, math.sin(a) * 0.16), 0.009, 0.003, sides=8, mat=IRON, tint=(0.58, 0.48, 0.36), lods=NEAR)
    smooth_cable(s, (-2.35, RIDGE + 0.18, 0.0), (-2.55, FLOOR + 0.15, 0.08), 0.06, 0.009, 8, 8, IRON, (0.45, 0.42, 0.38))

# --- Adentro de la cabina ---------------------------------------------------------------------------------------------------
s.chunk("c04")
round_bunk(s, -1.88, FLOOR, -1.35, long=1.85, wide=0.8, blanket=(0.38, 0.44, 0.34))
with s.beveled(0.010):
    table(s, -0.35, FLOOR, -1.98, w=1.7, d=0.62)
    chair(s, -0.2, FLOOR, -1.25, 0.5)
    s.push(-0.75, FLOOR + 0.78, -2.02, math.pi - 0.15)
    s.box((0, 0.17, 0), (0.56, 0.34, 0.32), PAINT, (0.44, 0.50, 0.38), NEAR, step=1, bevel=0.018)
    for q in (-0.17, 0.02):
        s.tube((q, 0.22, -0.158), (q, 0.22, -0.182), 0.062, sides=16, mat=IRON, tint=(0.40, 0.40, 0.38), lods=NEAR)
        s.tube((q, 0.22, -0.162), (q, 0.22, -0.186), 0.052, sides=16, mat="glass_dirty", lods=NEAR)
    for q in (-0.2, -0.1, 0.0, 0.1, 0.2):
        s.tube((q, 0.08, -0.16), (q, 0.08, -0.19), 0.022, 0.018, sides=12, mat=DARK, lods=NEAR)
    s.pop()
    s.box((0.12, FLOOR + 0.79, -1.95), (0.42, 0.012, 0.30), PACK, (0.95, 0.92, 0.84), NEAR, bevel=0.003)
    lathe(s, [(0.004, 0.0), (0.040, 0.0), (0.042, 0.095), (0.036, 0.102), (0.032, 0.092), (0.032, 0.012)], PAINT, 16, (0.8, 0.8, 0.75), NEAR, center=(0.38, -1.86))
    # Estufita de tambor torneada (24 lados) con anillos reforzados y caño de 18 lados.
    s.push(0.86, FLOOR, 0.62)
    lathe(s, [(0.01, 0.14), (0.20, 0.14), (0.212, 0.16), (0.20, 0.18), (0.20, 0.42), (0.212, 0.44), (0.20, 0.46),
              (0.20, 0.70), (0.212, 0.715), (0.195, 0.728), (0.01, 0.728)], IRON, 24, (0.62, 0.52, 0.48), BOTH)
    s.box((0, 0.012, 0), (0.7, 0.024, 0.7), IRON, (0.55, 0.5, 0.48), NEAR, bevel=0.008)
    for a in (0.5, 2.6, 4.7):
        s.tube((math.cos(a) * 0.17, 0, math.sin(a) * 0.17), (math.cos(a) * 0.15, 0.18, math.sin(a) * 0.15), 0.022, 0.019, sides=12, mat=IRON, lods=NEAR)
    s.box((0, 0.36, -0.198), (0.20, 0.18, 0.032), IRON, (0.4, 0.36, 0.34), NEAR, bevel=0.008)
    s.tube((0, 0.72, 0), (0, 3.55, 0), 0.062, sides=18, mat=IRON, tint=(0.7, 0.6, 0.55), caps=False)
    lathe(s, [(0.064, 3.52), (0.140, 3.56), (0.020, 3.69), (0.004, 3.69)], IRON, 18, (0.60, 0.52, 0.48), NEAR)
    s.solid((0, 0.4, 0), (0.42, 0.8, 0.42))
    s.pop()
    for i in range(7):
        s.beam((-2.30, FLOOR + 0.5, 0.42 + i * 0.045), (-2.30, FLOOR + 0.78 + 0.01 * (i % 2), 0.42 + i * 0.045), 0.018, 0.018, DARK, lods=NEAR, bevel=0.004)
    s.box((-0.02, FLOOR + 2.22, -2.35), (1.1, 0.26, 0.018), PLANK, (1.0, 0.9, 0.7), NEAR, bevel=0.005)
    s.box((-2.33, FLOOR + 1.45, 0.0), (0.015, 0.75, 0.50), PACK, (0.96, 0.92, 0.80), NEAR, bevel=0.004)
    s.box((-2.318, FLOOR + 1.52, -0.05), (0.012, 0.16, 0.14), PAINT, (0.75, 0.20, 0.14), NEAR, bevel=0.003)
    s.box((-2.2, FLOOR + 2.08, 1.5), (0.26, 0.032, 1.2), PLANK, lods=NEAR, bevel=0.007)
    for i in range(5):
        tin_can(s, -2.2, FLOOR + 2.095, 1.05 + i * 0.2, 0.125, 0.048, s.tint(0.3, 0.75))
    # Tacho cilíndrico redondo (20 lados) con reborde.
    lathe(s, [(0.01, FLOOR), (0.15, FLOOR), (0.152, FLOOR + 0.415), (0.158, FLOOR + 0.425), (0.146, FLOOR + 0.425), (0.144, FLOOR + 0.02)], PAINT, 20, (0.5, 0.55, 0.42), NEAR, center=(0.62, -2.1))
s.lantern(0.2, FLOOR + 1.86, -0.4, reach=15.0)

with s.aside(155804):
    with s.beveled(0.008):
        s.box((-2.23, FLOOR + 2.12, -1.00), (0.24, 0.028, 1.38), PLANK, s.tint(0.10, 0.90), NEAR)
        for dz in (-1.52, -0.48):
            s.beam((-2.35, FLOOR + 1.98, dz), (-2.13, FLOOR + 2.11, dz), 0.026, 0.032, DARK, lods=NEAR)
        book_row(s, -2.23, FLOOR + 2.135, -1.52, math.pi / 2, count=7)
        bottle(s, -2.22, FLOOR + 2.135, -0.82, 0.25, 0.036, (0.28, 0.46, 0.24))
        tin_can(s, -2.22, FLOOR + 2.135, -0.68, 0.12, 0.044, (0.76, 0.66, 0.52))
        ammo_box(s, -2.22, FLOOR + 2.135, -0.48, 0.04, tint=(0.46, 0.32, 0.24))
        for sy in (FLOOR + 1.46, FLOOR + 1.84):
            s.box((-1.82, sy, 2.24), (0.94, 0.028, 0.24), PLANK, s.tint(0.10, 0.90), NEAR)
            for dx in (-0.34, 0.34):
                s.beam((-1.82 + dx, sy - 0.16, 2.35), (-1.82 + dx, sy - 0.01, 2.14), 0.026, 0.032, DARK, lods=NEAR)
        book_row(s, -2.14, FLOOR + 1.855, 2.24, 0.0, count=6)
        tin_can(s, -1.56, FLOOR + 1.855, 2.24, 0.11, 0.042, (0.72, 0.68, 0.56))
        bottle(s, -1.96, FLOOR + 1.475, 2.24, 0.24, 0.035, (0.44, 0.28, 0.16))
        tin_can(s, -1.78, FLOOR + 1.475, 2.24, 0.11, 0.040, (0.64, 0.28, 0.22))
        for dz in (1.05, 1.95):
            s.beam((-2.35, FLOOR + 1.96, dz), (-2.10, FLOOR + 2.07, dz), 0.026, 0.032, DARK, lods=NEAR)
        bottle(s, -2.20, FLOOR + 2.095, 2.02, 0.26, 0.038, (0.48, 0.30, 0.16))
        # Radio mejorada en la mesa.
        s.tube((-0.56, FLOOR + 1.12, -1.94), (-0.52, FLOOR + 1.88, -1.88), 0.008, 0.004, sides=10, mat=IRON, tint=(0.76, 0.76, 0.78), lods=NEAR)
        s.box((-0.42, FLOOR + 0.805, -1.86), (0.065, 0.04, 0.105), DARK, (0.20, 0.20, 0.22), NEAR, bevel=0.008)
        smooth_cable(s, (-0.52, FLOOR + 0.84, -1.88), (-0.42, FLOOR + 0.81, -1.86), 0.025, 0.006, 8, 8, DARK, (0.15, 0.15, 0.15))
        s.box((-0.18, FLOOR + 0.795, -1.90), (0.16, 0.014, 0.22), PACK, (0.94, 0.91, 0.82), NEAR, bevel=0.003)
        s.box((-0.02, FLOOR + 0.795, -1.90), (0.16, 0.014, 0.22), PACK, (0.91, 0.88, 0.78), NEAR, bevel=0.003)
        for k, dz in enumerate((-2.16, -2.09)):
            s.tube((0.02, FLOOR + 0.805, dz), (0.42, FLOOR + 0.805, dz + 0.02 * k), 0.024, sides=14, mat=PACK, tint=(0.90, 0.86, 0.74), lods=NEAR)
        coffee_pot(s, -0.05, FLOOR + 0.78, -2.12, 0.6, tint=(0.24, 0.36, 0.46))
        s.box((-0.82, FLOOR + 0.12, -2.02), (0.28, 0.24, 0.19), DARK, (0.20, 0.20, 0.22), NEAR, bevel=0.014)
        for dx, col in ((-0.08, (0.72, 0.18, 0.14)), (0.08, (0.16, 0.16, 0.18))):
            s.tube((-0.82 + dx, FLOOR + 0.24, -2.02), (-0.82 + dx, FLOOR + 0.275, -2.02), 0.015, sides=12, mat=IRON, tint=col, lods=NEAR)
            smooth_cable(s, (-0.82 + dx, FLOOR + 0.27, -2.02), (-0.75 + dx * 0.5, FLOOR + 0.78, -2.02), 0.08, 0.008, 8, 8, DARK, col)
        s.box((-2.32, FLOOR + 1.18, 0.42), (0.012, 0.28, 0.22), PACK, (0.94, 0.90, 0.78), NEAR, bevel=0.003)
        for dy, dz in ((1.62, -0.10), (1.42, 0.12), (1.28, -0.14)):
            s.tube((-2.33, FLOOR + dy, dz), (-2.305, FLOOR + dy, dz), 0.014, sides=10, mat=PAINT, tint=(0.78, 0.18, 0.14), lods=NEAR)
        s.box((2.30, FLOOR + 1.48, -2.06), (0.13, 0.34, 0.28), "plaster_damp", (0.92, 0.92, 0.88), NEAR, bevel=0.012)
        s.box((2.23, FLOOR + 1.48, -2.06), (0.012, 0.16, 0.045), PAINT, (0.78, 0.16, 0.14), NEAR, bevel=0.003)
        s.box((2.23, FLOOR + 1.48, -2.06), (0.012, 0.045, 0.16), PAINT, (0.78, 0.16, 0.14), NEAR, bevel=0.003)
        s.box((1.72, FLOOR + 1.72, 2.33), (0.76, 0.10, 0.03), DARK, lods=NEAR, bevel=0.007)
        for px in (1.46, 1.64, 1.82, 2.00):
            s.tube((px, FLOOR + 1.72, 2.32), (px, FLOOR + 1.74, 2.24), 0.014, sides=12, mat=DARK, lods=NEAR)
    smooth_cloth(
        s,
        lambda u, v: (
            1.64 + (u - 0.5) * (0.28 + 0.18 * v),
            FLOOR + 1.72 - 0.88 * v,
            2.26 - 0.07 * math.sin(u * 11.0) * v - 0.04 * v,
        ),
        14, 10, mat=PACK, tint=(0.44, 0.46, 0.34), lods=NEAR, uv_scale=1.6,
    )
    smooth_cloth(
        s,
        lambda u, v: (
            1.96 + (u - 0.5) * 0.15,
            FLOOR + 1.72 - 0.62 * v,
            2.25 - 0.035 * math.sin(u * 9.0) * v,
        ),
        12, 8, mat=PACK, tint=(0.56, 0.30, 0.24), lods=NEAR, uv_scale=1.6,
    )
    sleeping_bag(s, -1.88, FLOOR + 0.58, -0.78, math.pi / 2 + 0.12, tint=(0.54, 0.36, 0.26), rolled=True)
    with s.beveled(0.009):
        chest(s, -1.86, FLOOR, -1.35, 0.64, 0.32, 0.42, 0.08, tint=(0.62, 0.56, 0.44), solid=False)
    # Mochila apoyada al pie del catre, sin penetrarlo ni pisar el spot 1 en (-1.74, 0.42).
    backpack(s, -1.98, FLOOR, -0.14, 1.15, tint=(0.44, 0.48, 0.34))
    boots_pair(s, -1.28, FLOOR, -1.08, 0.65)
    with s.beveled(0.009):
        chest(s, 1.98, FLOOR, 2.02, 0.62, 0.42, 0.44, -0.18, solid=False)
    tin_can(s, 1.94, FLOOR + 0.42, 1.98, 0.11, 0.04, (0.72, 0.68, 0.58))
    coffee_pot(s, 0.74, FLOOR + 0.725, 0.53, -0.6, tint=(0.62, 0.24, 0.20))
    bucket(s, 0.48, FLOOR, 0.78, 0.3, tint=(0.48, 0.46, 0.44))
    s.tube((0.64, FLOOR, 0.44), (0.72, FLOOR + 0.76, 0.52), 0.009, sides=10, mat=IRON, tint=(0.35, 0.34, 0.34), lods=NEAR)
    for k in range(4):
        round_log(s, (0.92 + k * 0.08, FLOOR + 0.045, 0.96), (0.94 + k * 0.08, FLOOR + 0.045, 1.32), 0.042, sides=14, lods=NEAR, rows=2, rough=0.05)

# --- Reflector, pluma con roldana torneada y mástil -------------------------------------------------------------------------
s.push(-3.02, FLOOR, -3.02, math.pi / 4)
s.tube((0, 0, 0), (0, 1.0, 0), 0.07, sides=18, mat=IRON)
lathe(s, [(0.02, 0.0), (0.23, 0.0), (0.22, 0.035), (0.14, 0.06), (0.07, 0.08)], IRON, 22, (0.50, 0.48, 0.46), NEAR)
with s.beveled(0.008):
    for e in (-1, 1):
        s.beam((e * 0.36, 0.98, 0), (e * 0.36, 1.42, 0), 0.05, 0.03, IRON)
    s.beam((-0.38, 1.0, 0), (0.38, 1.0, 0), 0.05, 0.05, IRON)
s.push(0, 1.42, 0, 0, -math.pi / 2 - 0.30)
lathe(s, [(0.02, -0.30), (0.20, -0.24), (0.33, -0.05), (0.36, 0.16), (0.33, 0.16)], PAINT, 24, (0.52, 0.56, 0.44))
lathe(s, [(0.33, 0.13), (0.01, 0.10)], "lamp_glow", 24, (1, 1, 1), smooth=False)
lathe(s, [(0.37, 0.12), (0.37, 0.19), (0.33, 0.19)], IRON, 24, (0.8, 0.75, 0.7), NEAR)
s.pop()
s.lamp((0, 1.35, -0.55), 24.0, 0xFFE2A8)
s.solid((0, 0.85, 0), (0.6, 1.7, 0.6))
s.pop()
with s.beveled(0.014):
    s.beam((-1.9, TOP + 0.15, -0.55), (-4.9, TOP - 0.05, -0.55), 0.13, 0.16, DARK)
    s.beam((-2.45, FLOOR + 1.1, -0.55), (-4.1, TOP - 0.05, -0.55), 0.09, 0.10, DARK)
# Roldana torneada con garganta real (24 lados) y sogas de 10 lados.
s.push(-4.72, TOP - 0.28, -0.55, 0, math.pi / 2)
lathe(s, [(0.025, -0.055), (0.155, -0.055), (0.155, -0.038), (0.118, -0.018), (0.118, 0.018), (0.155, 0.038), (0.155, 0.055), (0.025, 0.055)], IRON, 24, (0.56, 0.52, 0.48), BOTH)
s.pop()
s.tube((-4.60, TOP - 0.28, -0.55), (-4.58, 1.0, -0.55), 0.016, sides=10, mat=PLANK, tint=(0.8, 0.7, 0.5), caps=False)
s.tube((-4.86, TOP - 0.28, -0.55), (-3.42, FLOOR + 0.9, -0.55), 0.016, sides=10, mat=PLANK, tint=(0.8, 0.7, 0.5), caps=False)
# Mástil redondo de 18 lados y crucetas tubulares de 12 lados.
s.tube((2.6, RIDGE - 0.3, 0), (2.6, RIDGE + 3.4, 0), 0.052, 0.030, sides=18, mat=IRON)
for y, w in ((2.6, 0.75), (2.9, 0.6), (3.2, 0.45)):
    s.tube((2.6 - w, RIDGE + y, 0), (2.6 + w, RIDGE + y, 0), 0.016, sides=12, mat=IRON, lods=BOTH)
for p in ((-3.3, RIDGE + 0.15, 0), (3.2, RIDGE - 1.9, 3.5), (3.2, RIDGE - 1.9, -3.5)):
    smooth_cable(s, (2.6, RIDGE + 2.3, 0), p, 0.05, 0.010, 6, 8, IRON, (0.5, 0.48, 0.46), lods=BOTH)


def flag(u, v):
    w = 0.11 * math.sin(u * 8 + v * 1.4) * u
    return (2.6 + u * 1.15, RIDGE + 2.2 - v * 0.62 - 0.26 * u * u, w)


smooth_cloth(s, flag, 18, 10, mat=PACK, tint=(0.64, 0.20, 0.15), keep=lambda u, v: not (u > 0.55 and abs(v - 0.5) < 0.12 + (u - 0.55) * 0.5), uv_scale=1.6)

with s.aside(155805):
    s.push(-3.02, FLOOR, -3.02, math.pi / 4)
    s.push(0, 1.42, 0, 0, -math.pi / 2 - 0.30)
    for ang in (0.0, math.pi / 2):
        ca, sa = math.cos(ang), math.sin(ang)
        s.tube((-ca * 0.34, 0.195, -sa * 0.34), (ca * 0.34, 0.195, sa * 0.34), 0.011, sides=10, mat=IRON, tint=(0.40, 0.38, 0.36), lods=NEAR)
    s.tube((-0.12, -0.28, 0.0), (-0.12, -0.37, 0.0), 0.012, sides=10, mat=IRON, lods=NEAR)
    s.tube((0.12, -0.28, 0.0), (0.12, -0.37, 0.0), 0.012, sides=10, mat=IRON, lods=NEAR)
    s.tube((-0.12, -0.37, 0.0), (0.12, -0.37, 0.0), 0.014, sides=10, mat=DARK, lods=NEAR)
    s.pop()
    s.pop()
    for dz in (-0.09, 0.09):
        s.box((-4.72, TOP - 0.16, -0.55 + dz), (0.12, 0.28, 0.022), IRON, (0.44, 0.40, 0.38), NEAR, bevel=0.006)
    s.tube((-4.72, TOP - 0.28, -0.66), (-4.72, TOP - 0.28, -0.44), 0.026, sides=14, mat=IRON, tint=(0.6, 0.56, 0.52), lods=NEAR)
    s.box((-4.10, TOP - 0.06, -0.55), (0.24, 0.22, 0.18), IRON, (0.46, 0.42, 0.40), NEAR, bevel=0.010)
    # Gancho forjado curvo de 10 segmentos tubulares (no vigas cuadradas).
    s.tube((-4.58, 1.02, -0.55), (-4.58, 0.88, -0.55), 0.024, 0.018, sides=12, mat=IRON, tint=(0.52, 0.46, 0.42), lods=NEAR)
    hk_pts = [Vector((-4.58 + math.sin(a) * 0.072, 0.80 - math.cos(a) * 0.088, -0.55)) for a in [lerp(0.0, 4.35, i / 10) for i in range(11)]]
    for i, (p0, p1) in enumerate(zip(hk_pts, hk_pts[1:])):
        s.tube(p0, p1, lerp(0.017, 0.009, i / 10), lerp(0.017, 0.009, (i + 1) / 10), sides=10, mat=IRON, tint=(0.52, 0.46, 0.42), caps=(i == 9), lods=NEAR)
    smooth_cable(s, (-3.42, FLOOR + 0.90, -0.55), (-3.06, FLOOR + 0.10, -0.30), 0.08, 0.015, 8, 10, PLANK, (0.80, 0.70, 0.50))
    # Veleta y anemómetro con copas hemisféricas torneadas (14 lados).
    vy = RIDGE + 1.48
    s.tube((2.06, vy, 0.0), (3.14, vy, 0.0), 0.013, sides=12, mat=IRON, tint=(0.56, 0.52, 0.48), lods=BOTH)
    s.box((3.04, vy + 0.02, 0.0), (0.24, 0.14, 0.015), PAINT, (0.72, 0.24, 0.18), BOTH, bevel=0.005)
    s.tube((2.18, vy + 0.055, 0.0), (2.02, vy, 0.0), 0.012, 0.004, sides=8, mat=IRON, lods=NEAR)
    s.tube((2.18, vy - 0.055, 0.0), (2.02, vy, 0.0), 0.012, 0.004, sides=8, mat=IRON, lods=NEAR)
    for a in (0.4, 2.5, 4.6):
        ex, ez = 2.6 + math.cos(a) * 0.24, math.sin(a) * 0.24
        s.tube((2.6, vy + 0.32, 0.0), (ex, vy + 0.32, ez), 0.010, sides=10, mat=IRON, lods=NEAR)
        s.push(ex, vy + 0.32, ez, -a, math.pi / 2)
        lathe(s, [(0.005, -0.044), (0.028, -0.036), (0.044, -0.012), (0.046, 0.012), (0.040, 0.012)], PAINT, 14, (0.76, 0.74, 0.68), NEAR)
        s.pop()
    smooth_cable(s, (2.6, RIDGE + 2.55, 0.03), (2.42, TOP + 0.42, 0.15), 0.14, 0.010, 8, 8, DARK, (0.18, 0.18, 0.20))

# --- Abajo: carpa suave, fogón con troncos redondos, mesa de mapas, generador -----------------------------------------------
s.chunk("c05")
s.push(-5.6, 0, -3.6, 0.55)


def tent(side):
    def fn(u, v):
        z = -1.5 + 3.0 * u
        top = 1.85 - (0.95 * max(0.0, u - 0.45) ** 1.3 * 2) - 0.07 * math.sin(u * math.pi)
        x = side * (1.35 * v - 0.09 * math.sin(v * math.pi))
        sag = -0.11 * math.sin(v * math.pi) * (0.6 + 0.6 * u)
        folds = 0.025 * noise.noise(Vector((u * 5.5, v * 4.5, side * 3))) + 0.014 * math.sin(u * 14.0) * math.sin(v * math.pi)
        y = lerp(top, 0.02, v) + sag + folds
        return (x, max(0.01, y), z)
    return fn


OLIVE = (0.50, 0.53, 0.38)
smooth_cloth(s, tent(-1), 28, 16, mat=CANVAS, tint=OLIVE)
smooth_cloth(s, tent(1), 28, 16, mat=CANVAS, tint=[c * 0.94 for c in OLIVE], keep=lambda u, v: not (0.30 < u < 0.52 + 0.15 * v and 0.25 < v < 0.85))
# Palos redondos de la carpa (16 lados) en vez de vigas cuadradas.
round_log(s, (0, -0.05, -1.48), (0, 1.92, -1.48), 0.036, sides=16, lods=BOTH, rows=2, caps=(False, True))
round_log(s, (0, -0.05, 1.40), (0.35, 0.95, 1.30), 0.034, sides=14, lods=NEAR, rows=2, caps=(False, True))
round_log(s, (0, 1.86, -1.55), (0, 1.80, 0.1), 0.030, sides=14, lods=NEAR, rows=2)
for e in (-1, 1):
    smooth_cable(s, (0, 1.85, -1.5), (e * 0.7, 0.02, -2.6), 0.03, 0.010, 6, 8, PLANK, (0.8, 0.7, 0.5))
# Choque de la carpa (idéntico al original para todos los tests de raycast y walk).
s.solid((-1.18, 0.24, 0.0), (0.34, 0.48, 3.0))
s.solid((-0.80, 0.65, -0.625), (0.46, 0.42, 1.75))
s.solid((-0.80, 0.54, 0.875), (0.46, 0.30, 1.25))
s.solid((-0.41, 1.12, -0.625), (0.38, 0.56, 1.75))
s.solid((-0.41, 0.88, 0.875), (0.38, 0.44, 1.25))
s.solid((1.18, 0.24, -1.00), (0.34, 0.48, 1.00))
s.solid((0.80, 0.65, -1.00), (0.46, 0.42, 1.00))
s.solid((0.41, 1.12, -1.00), (0.38, 0.56, 1.00))
s.solid((1.25, 0.11, -0.075), (0.22, 0.22, 0.85))
s.solid((1.18, 0.24, 0.925), (0.34, 0.48, 1.15))
s.solid((0.80, 0.54, 0.925), (0.47, 0.30, 1.15))
s.solid((0.40, 0.88, 0.925), (0.36, 0.44, 1.15))
s.solid((0.0, 1.61, -0.625), (0.52, 0.46, 1.75))
s.solid((0.0, 1.31, 0.575), (0.52, 0.50, 0.65))
s.solid((0.0, 1.04, 1.20), (0.52, 0.32, 0.60))
s.solid((0, 0.55, 1.25), (1.9, 1.1, 0.4))
s.box((0, 0.015, -0.1), (2.2, 0.03, 2.9), CANVAS, (0.42, 0.40, 0.32), BOTH, step=1.5, bevel=0.008)
s.spot((0, 0.03, -0.55), 0.0, 0)
with s.aside(155806):
    # Estacas redondas (12 lados) y vientos suaves.
    for e in (-1, 1):
        round_log(s, (e * 0.72, -0.05, -2.62), (e * 0.68, 0.22, -2.55), 0.020, sides=12, lods=NEAR, rows=1, caps=(False, True))
        for gz in (-1.05, 0.15, 1.15):
            smooth_cable(s, (e * 1.32, 0.12, gz), (e * 1.72, 0.02, gz), 0.015, 0.008, 4, 8, PLANK, (0.80, 0.72, 0.54))
            round_log(s, (e * 1.75, -0.04, gz), (e * 1.68, 0.20, gz), 0.018, sides=12, lods=NEAR, rows=1, caps=(False, True))
    sleeping_bag(s, -0.34, 0.03, 0.42, 0.06, tint=(0.36, 0.44, 0.34))
    sleeping_bag(s, 0.28, 0.03, 0.26, math.pi / 2 - 0.12, tint=(0.54, 0.32, 0.24), rolled=True)
    # Mochila realista afuera de la carpa (desplazada limpiamente fuera de la lona, sin penetración).
    backpack(s, -1.62, 0.0, -1.14, 0.72, tint=(0.48, 0.52, 0.36))
    boots_pair(s, -1.52, 0.0, -0.56, 1.15)
    storm_lantern(s, -1.24, 0.0, -1.56, lit=False)
s.pop()

# Fogón, trípode de palos redondos, olla torneada y troncos-banco redondos (22 lados).
round_campfire(s, -2.6, -6.2)
round_log(s, (-3.35, -0.04, -6.2), (-3.1, 1.16, -6.2), 0.034, sides=14, lods=NEAR, rows=2, caps=(False, True))
round_log(s, (-1.85, -0.04, -6.2), (-2.1, 1.16, -6.2), 0.034, sides=14, lods=NEAR, rows=2, caps=(False, True))
s.tube((-3.25, 1.08, -6.2), (-1.95, 1.08, -6.2), 0.022, sides=12, mat=IRON, lods=NEAR)
# Olla de hierro fundido torneada (24 lados) con panza, tapa y asas.
s.push(-2.6, 0.55, -6.2)
lathe(s, [(0.01, 0.0), (0.125, 0.0), (0.155, 0.055), (0.162, 0.145), (0.152, 0.225), (0.166, 0.242), (0.154, 0.252)], IRON, 24, (0.38, 0.36, 0.35), NEAR)
lathe(s, [(0.158, 0.246), (0.145, 0.268), (0.040, 0.285), (0.022, 0.298), (0.026, 0.312), (0.005, 0.316)], IRON, 24, (0.46, 0.44, 0.42), NEAR)
s.tube((0, 0.25, 0), (0, 0.53, 0), 0.008, sides=8, mat=IRON, lods=NEAR)
s.pop()
# Troncos-banco alrededor del fogón: 22 lados, corteza orgánica, bordes biselados y tapas aserradas claras!
round_log(s, (-3.6, 0.2, -7.4), (-1.7, 0.2, -7.55), 0.20, sides=22, rows=5)
s.solid((-2.65, 0.2, -7.48), (1.9, 0.4, 0.36), 0.08)
round_log(s, (-0.95, 0.2, -6.9), (-0.8, 0.2, -5.4), 0.20, sides=22, rows=5)
s.solid((-0.88, 0.2, -6.15), (0.36, 0.4, 1.5), 0.1)
s.lantern(1.1, 2.05, -3.45, arm=(0.0, 0.5), reach=13.0)

with s.aside(155807):
    round_log(s, (-2.60, -0.04, -5.42), (-2.60, 1.18, -6.20), 0.032, sides=14, lods=NEAR, rows=2, caps=(False, True))
    for dz in (-0.12, -0.06, 0.0, 0.06, 0.12):
        s.tube((-2.38, 0.19, -6.18 + dz), (-2.04, 0.19, -6.18 + dz), 0.008, sides=8, mat=IRON, tint=(0.36, 0.34, 0.32), lods=NEAR)
    coffee_pot(s, -2.22, 0.20, -6.16, 2.1, tint=(0.24, 0.34, 0.44))
    # Montoncito de leña redonda (14 lados) al costado del fogón.
    for k in range(5):
        round_log(s, (-3.68, 0.055 + (k // 3) * 0.085, -5.98 + (k % 3) * 0.095),
                  (-3.22, 0.055 + (k // 3) * 0.085, -5.86 + (k % 3) * 0.095), 0.048, sides=14, lods=NEAR, rows=2, rough=0.05)
    lathe(s, [(0.005, 0.39), (0.095, 0.39), (0.128, 0.415), (0.118, 0.418), (0.090, 0.398), (0.005, 0.398)], PAINT, 20, (0.76, 0.78, 0.76), NEAR, center=(-2.25, -7.45))
    tin_can(s, -2.02, 0.39, -7.48, 0.10, 0.038, (0.72, 0.64, 0.50))
    bottle(s, -2.95, 0.39, -7.42, 0.25, 0.036, (0.28, 0.44, 0.22))
    bottle(s, -0.88, 0.39, -5.82, 0.24, 0.035, (0.48, 0.28, 0.16))
    tin_can(s, -0.92, 0.39, -6.08, 0.10, 0.038, (0.64, 0.30, 0.24))
    tin_can(s, -2.92, 0.0, -6.88, 0.10, 0.040, (0.76, 0.72, 0.62), lying=0.7)
    bottle(s, -1.62, 0.0, -5.58, 0.25, 0.036, (0.26, 0.42, 0.22), lying=-0.4)
    with s.beveled(0.010):
        chest(s, -1.55, 0.0, -7.08, 0.48, 0.38, 0.38, 0.35, solid=False)
        table(s, 3.35, 0.0, -4.25, w=1.28, d=0.68, h=0.78, yaw=-0.22, solid=True)
    s.push(3.35, 0.78, -4.25, -0.22)
    s.box((-0.14, 0.008, 0.02), (0.62, 0.012, 0.44), PACK, (0.94, 0.90, 0.78), NEAR, bevel=0.003)
    for dx, dz in ((-0.38, -0.15), (0.12, 0.18)):
        stone(s, (dx, 0.03, dz), (0.07, 0.045, 0.06), "rock_quarry", cuts=3, lods=NEAR)
    field_radio(s, 0.34, 0.0, -0.06, -0.35, lit=True)
    storm_lantern(s, -0.46, 0.0, -0.16, lit=True)
    tin_can(s, -0.28, 0.0, 0.20, 0.09, 0.035, (0.30, 0.42, 0.50))
    s.pop()
    stool(s, 3.12, 0.0, -3.52, 0.4)
    ammo_box(s, 2.52, 0.0, -5.08, 0.48)
    ammo_box(s, 2.56, 0.21, -5.05, 0.32, tint=(0.30, 0.36, 0.24))
    jerrycan(s, 4.42, 0.0, -5.08, -0.35, tint=(0.36, 0.42, 0.28))
    portable_generator(s, 4.05, 0.0, -1.35, 0.18)
    jerrycan(s, 4.58, 0.0, -2.14, 0.42, tint=(0.66, 0.20, 0.16))
    jerrycan(s, 4.24, 0.0, -2.28, -0.22, tint=(0.38, 0.44, 0.30))
    pts_gen = [(3.62, 0.36, -1.52), (3.44, 0.025, -1.96), (3.24, 0.025, -2.48), (3.16, 0.025, -2.96), (3.16, 0.28, -3.04)]
    for p0, p1 in zip(pts_gen, pts_gen[1:]):
        s.tube(p0, p1, 0.017, sides=10, mat=DARK, tint=(0.14, 0.14, 0.16), lods=BOTH)

# --- Leña, tocón, letrina, carga caída, parapeto, tendedero y cerco ---------------------------------------------------------
s.chunk("c06")
round_firewood(s, 5.4, 0.6, math.pi / 2 + 0.05, long=2.6, high=1.15)
round_stump(s, 5.9, -1.9, 0.32, 0.45, axe=True)
for i in range(7):
    a = R.uniform(0, 6.28)
    x, z = 5.7 + math.cos(a) * R.uniform(0.6, 1.1), -1.9 + math.sin(a) * R.uniform(0.6, 1.1)
    round_log(s, (x, 0.06, z), (x + math.cos(a * 3) * 0.4, 0.07, z + math.sin(a * 3) * 0.4), 0.068, sides=14, lods=NEAR, rows=2, rough=0.05)
# Letrina biselada con techo acanalado suave.
s.push(5.6, 0, 5.2, 0.7 + math.pi / 2, roll=0.045)
w, d, h = 0.62, 0.65, 2.1
with s.beveled(0.008):
    plank_wall(s, (-w, -d), (w, -d), 0.02, h + 0.18, [(0.14, 0, 1.10, 1.95)], wide=0.16)
    plank_wall(s, (-w, d), (w, d), 0.02, h - 0.08, wide=0.16)
    plank_wall(s, (-w, -d), (-w, d), 0.02, h, wide=0.16)
    plank_wall(s, (w, -d), (w, d), 0.02, h, wide=0.16)
    smooth_tin(s, (-w - 0.15, h + 0.30, -d - 0.25), (2 * w + 0.3, 0, 0), (0, -0.34, 2 * d + 0.5))
    s.solid((0, h + 0.15, 0), (2 * w + 0.2, 0.2, 2 * d + 0.4))
    s.box((0, 0.24, 0.36), (2 * w - 0.06, 0.48, 0.5), PLANK, lods=NEAR)
    s.solid((0, 0.24, 0.36), (2 * w - 0.06, 0.48, 0.5))
    s.tube((0, 0.48, 0.34), (0, 0.486, 0.34), 0.14, sides=18, mat=DARK, tint=(0.15, 0.14, 0.13), lods=NEAR)
    s.plank_door((-w + 0.16, -d - 0.02), 0.92, 1.88, 2.2, y=0.06)
s.pop()
# Carga caída con cajones biselados, rollo de soga suave y latas de 16 lados.
with s.beveled(0.010):
    chest(s, -4.7, 0, -0.35, 0.95, 0.6, 0.6, 0.5, broken=True, solid=False)
    s.solid((-4.7, 0.2, -0.35), (0.9, 0.4, 0.6), 0.5)
    chest(s, -5.5, 0, 0.45, 0.7, 0.5, 0.5, -0.3)
    chest(s, -5.42, 0.5, 0.5, 0.55, 0.36, 0.4, 0.4)
smooth_coil(s, -4.0, 0, 0.6, 0.30, 3)
for i in range(9):
    a = R.uniform(0, 6.28)
    q = R.uniform(0.5, 1.2)
    tin_can(s, -4.7 + math.cos(a) * q, 0.0, -0.35 + math.sin(a) * q, 0.105, 0.044, (0.8, 0.76, 0.66), lying=a)
s.drum(4.7, 3.3, tint=(0.44, 0.50, 0.38))
s.drum(5.1, 2.75, tint=(0.55, 0.28, 0.2))
# Parapeto de bolsas de arena mullidas.
for k in range(3):
    for i in range(6 - k):
        a = -0.62 + (i + k * 0.5) * 0.235
        round_sandbag(s, 3.6 + math.sin(a) * 2.4, k * 0.20, -4.4 - math.cos(a) * 2.4 + 0.6, -a + R.uniform(-0.08, 0.08))
for i in range(3):
    a = -0.62 + (0.5 + i * 2) * 0.235
    s.solid((3.6 + math.sin(a) * 2.4, 0.32, -3.8 - math.cos(a) * 2.4), (1.16, 0.64, 0.38), -a)

with s.aside(155808):
    tool_shovel(s, 2.74, 0.0, -3.14, 0.65, lean=0.18)
    tool_pickaxe(s, 5.10, 0.0, -0.34, 1.35, lean=0.22)
    tool_hammer(s, 5.66, 0.0, -2.14, -0.45, tilt=0.35)
    ammo_box(s, -4.35, 0.0, 0.28, -0.45)
    jerrycan(s, -4.85, 0.0, 0.92, 0.85, tint=(0.62, 0.22, 0.16), lying=True)
    rustic_sign(s, 2.05, -7.20, 0.28, "VIGIA")
    # Tendedero con postes redondos (18 lados), cuerda suave y prendas con silueta real (camisa, pantalón, manta).
    p_a, p_b = Vector((-3.55, 0.0, 4.45)), Vector((-0.35, 0.0, 5.40))
    for p, lean in ((p_a, 0.06), (p_b, -0.08)):
        round_log(s, (p.x, -0.15, p.z), (p.x + lean, 1.92, p.z + lean), 0.055, sides=18, lods=BOTH, rows=3, caps=(False, True))
    smooth_cable(s, (p_a.x + 0.06, 1.80, p_a.z + 0.06), (p_b.x - 0.08, 1.80, p_b.z - 0.08), 0.16, 0.009, 10, 8, PLANK, (0.80, 0.72, 0.56), lods=BOTH)
    line_dir = (p_b - p_a).normalized()
    line_nrm = Vector((-line_dir.z, 0, line_dir.x))
    # 1. Camisa con hombros y mangas colgando.
    t0 = 0.20
    y_top = 1.80 - 0.16 * 4 * t0 * (1 - t0)
    c_g = p_a.lerp(p_b, t0)
    smooth_cloth(
        s,
        lambda u, v, c_g=c_g, y_top=y_top: (
            c_g + line_dir * ((u - 0.5) * (0.48 if v < 0.35 else 0.40))
            + line_nrm * (0.045 * math.sin(u * 9.0 + v * 3.0) * v + 0.06 * v)
            + Vector((0, y_top - 0.66 * v, 0))
        ),
        14, 10, mat=PACK, tint=(0.36, 0.46, 0.56), lods=NEAR,
        keep=lambda u, v: not (v > 0.38 and (u < 0.18 or u > 0.82)), uv_scale=1.6,
    )
    # 2. Pantalón con dos piernas separadas.
    t1 = 0.50
    y_top1 = 1.80 - 0.16 * 4 * t1 * (1 - t1)
    c_g1 = p_a.lerp(p_b, t1)
    smooth_cloth(
        s,
        lambda u, v, c_g=c_g1, y_top=y_top1: (
            c_g + line_dir * ((u - 0.5) * 0.40)
            + line_nrm * (0.04 * math.sin(u * 8.0 + v * 3.5) * v + 0.05 * v)
            + Vector((0, y_top - 0.72 * v, 0))
        ),
        14, 10, mat=PACK, tint=(0.66, 0.60, 0.46), lods=NEAR,
        keep=lambda u, v: not (v > 0.32 and 0.43 < u < 0.57), uv_scale=1.6,
    )
    # 3. Manta colgada con caída orgánica.
    t2 = 0.77
    y_top2 = 1.80 - 0.16 * 4 * t2 * (1 - t2)
    c_g2 = p_a.lerp(p_b, t2)
    smooth_cloth(
        s,
        lambda u, v, c_g=c_g2, y_top=y_top2: (
            c_g + line_dir * ((u - 0.5) * 0.46)
            + line_nrm * (0.055 * math.sin(u * 10.0 + v * 2.5) * v + 0.06 * v)
            + Vector((0, y_top - 0.60 * v - 0.03 * math.sin(u * math.pi), 0))
        ),
        14, 10, mat=PACK, tint=(0.58, 0.30, 0.24), lods=NEAR, uv_scale=1.6,
    )
    for c_p, yt, w_p in ((c_g, y_top, 0.42), (c_g1, y_top1, 0.36), (c_g2, y_top2, 0.42)):
        for du in (-w_p * 0.38, w_p * 0.38):
            pin = c_p + line_dir * du
            s.box((pin.x, yt + 0.02, pin.z), (0.018, 0.055, 0.018), PLANK, (0.90, 0.80, 0.60), NEAR, bevel=0.004)
    # Cerco rústico perimetral con postes y varas REDONDOS (18 y 14 lados, sin hexágonos).
    fence_runs = [
        ([(6.9, -3.1), (7.6, 0.2), (7.4, 3.6)], {1}),
        ([(3.2, 7.2), (0.1, 7.7), (-3.2, 7.1), (-6.1, 5.1)], {1}),
        ([(-7.4, 1.9), (-7.6, -1.1)], set()),
    ]
    for pts, fallen in fence_runs:
        for i, (px, pz) in enumerate(pts):
            if i == 1 and pts[0][0] == 3.2:
                round_log(s, (px - 0.5, 0.075, pz), (px + 0.75, 0.075, pz + 0.35), 0.078, sides=18, lods=NEAR, rows=3)
            else:
                round_log(s, (px, -0.15, pz), (px + s.rng.uniform(-0.10, 0.10), s.rng.uniform(1.05, 1.32), pz + s.rng.uniform(-0.10, 0.10)),
                          0.082, sides=18, lods=BOTH, taper=0.85, rows=3, caps=(False, True))
        for j, (a, b) in enumerate(zip(pts, pts[1:])):
            if j in fallen:
                round_log(s, (a[0], 0.45, a[1]), (b[0], 0.06, b[1]), 0.044, sides=14, lods=NEAR, taper=0.88, rows=3)
            else:
                for ry in (0.48, 0.92):
                    round_log(s, (a[0], ry, a[1]), (b[0], ry + s.rng.uniform(-0.08, 0.06), b[1]),
                              0.044, sides=14, lods=BOTH if ry > 0.7 else NEAR, taper=0.88, rows=3)
    # Escombros de madera biselados, chapas dobladas suaves y latas redondas.
    debris_planks = [
        (-4.9, 1.35, 0.95, 0.4), (-4.2, 1.65, 1.15, -0.6), (-1.9, 3.65, 1.25, 0.9),
        (4.1, 3.85, 0.85, 0.3), (6.3, -0.85, 1.10, -0.8), (1.4, 4.95, 1.30, 0.2),
        (-5.8, 3.15, 0.95, 1.1), (6.2, -3.95, 1.05, -0.5), (-3.1, -3.45, 0.85, 0.7),
    ]
    for dx, dz, dl, dyaw in debris_planks:
        s.push(dx, 0.025, dz, dyaw, roll=s.rng.uniform(-0.05, 0.05))
        s.box((0, 0, 0), (dl, 0.04, 0.19), PLANK, s.tint(0.14, 0.84), NEAR, step=2, bevel=0.008)
        s.pop()
    for sx, sz, syaw, mat_t in ((-5.2, 2.2, 0.6, "corrugated_rust"), (3.8, 4.6, -0.4, "corrugated_grey"), (6.5, 1.4, 1.2, "corrugated_rust"), (-2.2, 5.8, -0.9, "corrugated_rust")):
        s.push(sx, 0.04, sz, syaw, tilt=0.06)
        smooth_tin(s, (-0.45, 0.0, -0.55), (0.90, 0.0, 0.0), (0.0, 0.03, 1.10), mat_t, lods=NEAR, curl=0.06)
        s.pop()
    for cx, cz in ((-4.6, 1.15), (-5.2, -0.95), (4.35, 3.72), (5.55, 2.45), (-2.4, 3.4)):
        tin_can(s, cx, 0.0, cz, 0.10, 0.04, s.tint(0.2, 0.68), lying=s.rng.uniform(0, 3.14))
    s.tube((4.15, 0.04, 3.55), (4.85, 0.05, 4.10), 0.036, sides=14, mat=IRON, tint=(0.50, 0.42, 0.36), lods=NEAR)
    # Piedras naturales redondeadas (`cuts=3`, suaves) en el entorno.
    rock_spots = [
        (-3.45, -2.55, 0.38), (3.55, -2.55, 0.36), (-3.55, 3.45, 0.42), (3.50, 3.45, 0.40),
        (-7.1, 0.6, 0.52), (-6.8, 3.5, 0.46), (-4.5, 6.2, 0.55), (-1.4, 7.2, 0.48),
        (2.4, 6.8, 0.52), (6.4, 6.2, 0.44), (7.5, 2.4, 0.50), (7.2, -1.6, 0.46),
        (6.4, -4.9, 0.52), (4.9, -6.7, 0.42), (-4.2, -7.8, 0.44), (-7.5, -2.9, 0.48),
        (2.6, -7.5, 0.34), (7.8, -0.4, 0.42), (-5.6, 5.9, 0.45), (0.8, 6.5, 0.36),
    ]
    for rx, rz, rk in rock_spots:
        stone(s, (rx, rk * 0.19, rz), (rk, rk * s.rng.uniform(0.50, 0.72), rk * s.rng.uniform(0.75, 1.05)),
              "rock_quarry", cuts=3, yaw=s.rng.uniform(0, 3.14), rough=0.14, lods=NEAR)

# Botín: el catre de la cabina, la carpa (arriba) y la punta rota del balcón.
s.spot((-1.74, FLOOR, 0.42), 0.0, 0)
s.spot((3.05, FLOOR, 2.45), math.pi / 2, 2)
s.save(OUT, DATA, "torre de vigía")
