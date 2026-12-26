"""Superficies curvas para los sitios: torno, revoque descascarado, piedras y taludes. Lo usan `lighthouse.py` y `quarry.py`."""
import math

from mathutils import Vector, noise

from common_site import BOTH, FAR, NEAR, UV


def fbm(p, octaves=4):
    return noise.fractal(Vector(p), 1.0, 2.1, octaves, noise_basis="PERLIN_ORIGINAL")


def surf(s, fn, us, vs, mat, tint=(1, 1, 1), lods=BOTH, uv=None, keep=None, flip=False, smooth=True):
    """Superficie `fn(u, v)` sobre la grilla `us` x `vs`. `tint` puede ser una función de (u, v, punto); `keep(u, v)` agujerea."""
    P = [[Vector(fn(u, v)) for v in vs] for u in us]
    nu, nv = len(us), len(vs)

    def cross(i, k):
        a = P[min(i + 1, nu - 1)][k] - P[max(i - 1, 0)][k]
        b = P[i][min(k + 1, nv - 1)] - P[i][max(k - 1, 0)]
        n = a.cross(b)
        return (-n if flip else n)
    closed = (P[0][0] - P[-1][0]).length < 1e-4 and (P[0][-1] - P[-1][-1]).length < 1e-4
    N = [[cross(i, k) for k in range(nv)] for i in range(nu)]
    if closed:
        for k in range(nv):
            N[0][k] = N[-1][k] = N[0][k].normalized() + N[-1][k].normalized()
    for row in N:
        for n in row:
            if n.length < 1e-9:
                n.y = 1.0
            n.normalize()
    at = uv or (lambda u, v, p: (u, v))
    tone = tint if callable(tint) else (lambda u, v, p: tint)
    for i in range(nu - 1):
        for k in range(nv - 1):
            if keep and not keep((us[i] + us[i + 1]) / 2, (vs[k] + vs[k + 1]) / 2):
                continue
            q = ((i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1))
            pts = [P[a][b] for a, b in q]
            face = (pts[2] - pts[0]).cross(pts[3] - pts[1])
            if face.length < 1e-10:
                continue
            face = -face if flip else face
            ns = [N[a][b] for a, b in q] if smooth else None
            colors = [tone(us[a], vs[b], P[a][b]) for a, b in q]
            quad(s, pts, face, [at(us[a], vs[b], P[a][b]) for a, b in q], mat, colors, lods, ns)


def quad(s, pts, face, uvs, mat, colors, lods, normals=None):
    """`Site.poly` con un color por vértice."""
    marks = [len(b.c) for b in s.current]
    s.poly(pts, face, uvs, mat, (1, 1, 1), lods, normals)
    # El orden pudo darse vuelta: el color se busca por la coordenada.
    for lod in lods:
        b = s.current[lod]
        fresh = b.uv[marks[lod]:]
        reverse = len(uvs) > 1 and fresh[0] != uvs[0]
        order = list(reversed(colors)) if reverse else list(colors)
        for j, c in enumerate(order):
            b.c[marks[lod] + j] = c


def lathe(s, profile, mat, sides=32, tint=(1, 1, 1), lods=BOTH, center=(0, 0), arc=(0.0, 1.0), smooth=True, inside=False):
    """Torno: `profile` = [(radio, y)…] de abajo hacia arriba, por afuera (o por adentro)."""
    big = max(r for r, _ in profile)
    around = max(1, round(2 * math.pi * big * UV))
    length = [0.0]
    for (r0, y0), (r1, y1) in zip(profile, profile[1:]):
        length.append(length[-1] + math.hypot(r1 - r0, y1 - y0))
    for lod in lods:
        n = sides if lod == 0 else max(8, sides // 2)
        us = [arc[0] + (arc[1] - arc[0]) * i / n for i in range(n + 1)]

        def fn(u, v):
            r, y = profile[int(v)]
            a = 2 * math.pi * u
            return (center[0] + math.sin(a) * r, y, center[1] - math.cos(a) * r)
        rows = list(range(len(profile)))
        if smooth:
            surf(s, fn, us, rows, mat, tint, (lod,), lambda u, v, p: (u * around, length[int(v)] * UV), flip=not inside)
        else:
            for k in rows[:-1]:
                surf(s, fn, us, [k, k + 1], mat, tint, (lod,), lambda u, v, p: (u * around, length[int(v)] * UV), flip=not inside)


def clip(poly, sign):
    """Parte de `poly` = [(u, v, f)…] donde `f * sign > 0`."""
    out = []
    for a, b in zip(poly, poly[1:] + poly[:1]):
        fa, fb = a[2] * sign, b[2] * sign
        if fa > 0:
            out.append(a)
        if (fa > 0) != (fb > 0):
            t = fa / (fa - fb)
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 0.0))
    return out


def peeled(s, at, normal, us, vs, field, uv, skin, under, skin_tint, under_tint, thick=0.025, keep=None):
    """Pared con revoque que se cayó: `field(u, v) > 0` = ladrillo a la vista, hundido `thick`, con canto en el borde.
    `at(u, v)` da el punto de afuera y `normal(u, v)` hacia dónde mira."""
    F = [[field(u, v) for v in vs] for u in us]
    for i in range(len(us) - 1):
        for k in range(len(vs) - 1):
            if keep and not keep((us[i] + us[i + 1]) / 2, (vs[k] + vs[k + 1]) / 2):
                continue
            cell = [(us[a], vs[b], F[a][b]) for a, b in ((i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1))]
            for sign, mat, tone, deep in ((-1, skin, skin_tint, 0.0), (1, under, under_tint, thick)):
                part = clip(cell, sign)
                if len(part) < 3:
                    continue
                ns = [Vector(normal(u, v)) for u, v, _ in part]
                pts = [Vector(at(u, v)) - n * deep for (u, v, _), n in zip(part, ns)]
                quad(s, pts, ns[0], [uv(u, v) for u, v, _ in part], mat, [tone(u, v) for u, v, _ in part], NEAR, ns)
            edge = [p for p in clip(cell, -1) if p[2] == 0.0]
            if len(edge) == 2:
                a, b = edge
                na, nb = Vector(normal(a[0], a[1])), Vector(normal(b[0], b[1]))
                pa, pb = Vector(at(a[0], a[1])), Vector(at(b[0], b[1]))
                side = (pb - pa).cross(na)
                if side.length > 1e-9:
                    for w in (side, -side):
                        s.poly([pa, pb, pb - nb * thick, pa - na * thick], w, [uv(a[0], a[1]), uv(b[0], b[1]), uv(b[0], b[1] + 0.02), uv(a[0], a[1] + 0.02)], "concrete_worn", (0.8, 0.78, 0.72), NEAR)


def stone(s, center, size, mat="rock_quarry", tint=None, lods=NEAR, rough=0.16, cuts=2, seed=None, yaw=0.0):
    """Piedra de cantos gastados: un cubo inflado y movido con ruido."""
    seed = s.rng.uniform(0, 900) if seed is None else seed
    tint = tint or s.tint(0.18, 0.92)
    h = Vector(size) / 2
    co, si = math.cos(yaw), math.sin(yaw)
    n = cuts + 1
    big = max(size)
    for axis in range(3):
        a, b = [i for i in range(3) if i != axis]
        for sg in (-1, 1):
            def fn(u, v):
                p = Vector((0, 0, 0))
                p[axis], p[a], p[b] = sg, u, v
                q = p.normalized() * 1.25
                p = p.lerp(q, 0.38)
                k = 1 + rough * noise.noise(p * 1.1 + Vector((seed, seed * 0.7, 0))) * 2
                p = Vector((p.x * h.x, p.y * h.y, p.z * h.z)) * k
                return (center[0] + p.x * co + p.z * si, center[1] + p.y, center[2] + p.z * co - p.x * si)
            ts = [-1 + 2 * i / n for i in range(n + 1)]
            flip = (sg < 0) != (axis == 1)
            surf(s, fn, ts, ts, mat, tint, lods, lambda u, v, p: ((u * h[a] + seed) * UV * 1.4, (v * h[b] + seed) * UV * 1.4), flip=flip, smooth=big < 0.9)


def coil(s, x, y, z, r=0.32, turns=4, thick=0.028, tint=(0.78, 0.70, 0.52)):
    """Rollo de soga en el piso."""
    prev = None
    for i in range(turns * 14 + 1):
        a = 2 * math.pi * i / 14
        t = i / (turns * 14)
        q = Vector((x + math.cos(a) * r * (1 - 0.12 * math.sin(t * 9)), y + thick + t * thick * turns * 1.3, z + math.sin(a) * r * (1 - 0.1 * math.cos(t * 7))))
        if prev:
            s.tube(prev, q, thick, sides=6, mat="planks_weathered", tint=tint, caps=False, lods=NEAR)
        prev = q


def buoy(s, x, y, z, r=0.42, color=(0.72, 0.22, 0.14), tilt=0.5, yaw=0.0):
    """Boya de chapa: bola con faja, caño y argolla."""
    s.push(x, y + r * 0.92, z, yaw, tilt)
    lathe(s, [(0.02, -r)] + [(r * math.cos(a), r * math.sin(a)) for a in [math.radians(-75 + 15 * i) for i in range(11)]] + [(0.02, r)], "metal_painted", 24, color)
    lathe(s, [(r * 1.0, -0.05), (r * 1.06, -0.04), (r * 1.06, 0.04), (r * 1.0, 0.05)], "metal_rust", 24, (0.9, 0.9, 0.9), NEAR)
    s.tube((0, r * 0.95, 0), (0, r * 1.55, 0), 0.045, sides=10, mat="metal_rust")
    for i in range(10):
        a0, a1 = 2 * math.pi * i / 10, 2 * math.pi * (i + 1) / 10
        s.tube((math.cos(a0) * 0.09, r * 1.62 + math.sin(a0) * 0.09, 0), (math.cos(a1) * 0.09, r * 1.62 + math.sin(a1) * 0.09, 0), 0.016, sides=6, mat="metal_rust", caps=False, lods=NEAR)
    s.pop()
    s.solid((x, y + r * 0.9, z), (r * 1.7, r * 1.8, r * 1.7))
