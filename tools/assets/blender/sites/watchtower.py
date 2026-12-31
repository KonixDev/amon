"""Torre de vigía: torre de madera de patas cruzadas con escalera en tramos, cabina con balcón y reflector; abajo, el campamento
de los que miraban. El balcón está roto de los dos lados: a la caja militar se llega por un tablón o de un salto.

    blender -b --factory-startup -P watchtower.py -- <carpeta de salida> <carpeta blood/sites>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Matrix, Vector, noise
from common_site import BOTH, FAR, NEAR, UV, WAVE, WAVE_DEEP, Site, lerp
from parts_monte import (CANVAS, CUT, DARK, IRON, PAINT, PLANK, cut_floor, flat, heading, hue, rects)
from parts_rock import lathe, surf

OUT, DATA = sys.argv[sys.argv.index("--") + 1:][:2]
s = Site("watchtower", seed=29)
R = s.rng

RISE, RUN, N = 0.34, 0.30, 7
LEVEL = (N + 1) * RISE
FLOOR = LEVEL * 4
FOOT, HEAD = 3.0, 2.45
OXIDE = (1.0, 0.60, 0.46)


def half(y):
    """Media planta de la torre a esa altura, por el eje de las patas."""
    return lerp(FOOT, HEAD, min(1.0, max(0.0, y / (FLOOR - 0.2))))


# --- Primitivas locales de alta calidad (biseles con normales ponderadas, curvatura orgánica, ondas sinusoidales) ----------
def _mul_c(c, k):
    return (c[0] * k, c[1] * k, c[2] * k)


def emit_poly(s, pts, face, uvs, mat, colors, lods=NEAR, normals=None):
    """Polígono con orientación verificada, colores por vértice y normales personalizadas."""
    vpts = [Vector(p) for p in pts]
    f = Vector(face)
    a = (vpts[1] - vpts[0]).cross(vpts[2] - vpts[0])
    if a.length < 1e-11 and len(vpts) > 3:
        a = (vpts[2] - vpts[0]).cross(vpts[3] - vpts[0])
    if a.length < 1e-11:
        return
    if a.dot(f) < 0:
        vpts = list(reversed(vpts))
        uvs = list(reversed(uvs))
        colors = list(reversed(colors))
        if normals is not None:
            normals = list(reversed(normals))
    marks = [len(b.c) for b in s.current]
    s.poly(vpts, f, uvs, mat, (1, 1, 1), lods, normals)
    for lod in lods:
        b = s.current[lod]
        for j, c in enumerate(colors):
            b.c[marks[lod] + j] = c


def bevel_box(s, center, size, mat, tint=None, lods=NEAR, bevel=0.012, ao_bot=1.0, ao_top=1.0, far_step=4.0):
    """Caja con los 12 cantos y 8 esquinas biselados (44 tris en LOD0) y normales ponderadas de cara.
    En LOD1 emite una caja liviana. Mantiene la veta alineada al lado más largo."""
    tint = tint or s.tint(0.08)
    cx, cy, cz = center
    sx, sy, sz = size
    hx, hy, hz = abs(sx) / 2, abs(sy) / 2, abs(sz) / 2
    b = min(bevel, hx * 0.36, hy * 0.36, hz * 0.36)
    if 0 in lods:
        if b < 1.2e-3:
            s.box(center, size, mat, tint, NEAR, step=2.4)
        else:
            ix, iy, iz = hx - b, hy - b, hz - b
            longest = max(range(3), key=lambda i: size[i])
            off0, off1 = s.rng.random(), s.rng.random()
            inv_h = 0.5 / max(hy, 1e-5)

            def col_y(ly):
                t = max(0.0, min(1.0, (ly + hy) * inv_h))
                return _mul_c(tint, lerp(ao_bot, ao_top, t))

            def uv_proj(p, axis):
                a, q = [i for i in range(3) if i != axis]
                if a == longest:
                    a, q = q, a
                return (off0 + (p[a] + (hx, hy, hz)[a]) * UV, off1 + (p[q] + (hx, hy, hz)[q]) * UV)

            # 6 caras principales con normal plana (sin abombado).
            for axis in range(3):
                a, q = [i for i in range(3) if i != axis]
                h_ax = (hx, hy, hz)[axis]
                ia, iq = (ix, iy, iz)[a], (ix, iy, iz)[q]
                for sg in (-1, 1):
                    n = [0.0, 0.0, 0.0]
                    n[axis] = float(sg)
                    nv = tuple(n)
                    lpts = []
                    for da, dq in ((-ia, -iq), (ia, -iq), (ia, iq), (-ia, iq)):
                        p = [0.0, 0.0, 0.0]
                        p[axis], p[a], p[q] = sg * h_ax, da, dq
                        lpts.append(p)
                    wpts = [(cx + p[0], cy + p[1], cz + p[2]) for p in lpts]
                    uvs = [uv_proj(p, axis) for p in lpts]
                    cols = [col_y(p[1]) for p in lpts]
                    emit_poly(s, wpts, nv, uvs, mat, cols, NEAR, [nv, nv, nv, nv])

            # 12 biseles de arista: interpolan la normal entre ambas caras adyacentes.
            hs = (hx, hy, hz)
            ins = (ix, iy, iz)
            for a, q in ((0, 1), (0, 2), (1, 2)):
                c_ax = 3 - a - q
                ic = ins[c_ax]
                for sa in (-1, 1):
                    for sq in (-1, 1):
                        na = [0.0, 0.0, 0.0]
                        na[a] = float(sa)
                        nq = [0.0, 0.0, 0.0]
                        nq[q] = float(sq)
                        nf = (na[0] + nq[0], na[1] + nq[1], na[2] + nq[2])
                        p0, p1, p2, p3 = [0.0, 0.0, 0.0], [0.0, 0.0, 0.0], [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]
                        p0[a], p0[q], p0[c_ax] = sa * hs[a], sq * ins[q], -ic
                        p1[a], p1[q], p1[c_ax] = sa * hs[a], sq * ins[q], ic
                        p2[a], p2[q], p2[c_ax] = sa * ins[a], sq * hs[q], ic
                        p3[a], p3[q], p3[c_ax] = sa * ins[a], sq * hs[q], -ic
                        lpts = (p0, p1, p2, p3)
                        wpts = [(cx + p[0], cy + p[1], cz + p[2]) for p in lpts]
                        uvs = [(off0 + (p[a] * sa + p[q] * sq) * UV, off1 + (p[c_ax] + hs[c_ax]) * UV) for p in lpts]
                        if c_ax != longest:
                            uvs = [(v, u) for u, v in uvs]
                        cols = [col_y(p[1]) for p in lpts]
                        emit_poly(s, wpts, nf, uvs, mat, cols, NEAR, [tuple(na), tuple(na), tuple(nq), tuple(nq)])

            # 8 esquinas triangulares biseladas.
            for esx in (-1, 1):
                for esy in (-1, 1):
                    for esz in (-1, 1):
                        p0 = (esx * hx, esy * iy, esz * iz)
                        p1 = (esx * ix, esy * hy, esz * iz)
                        p2 = (esx * ix, esy * iy, esz * hz)
                        wpts = [(cx + p[0], cy + p[1], cz + p[2]) for p in (p0, p1, p2)]
                        uvs = [(off0 + (p[0] + p[2]) * UV, off1 + p[1] * UV) for p in (p0, p1, p2)]
                        cols = [col_y(p[1]) for p in (p0, p1, p2)]
                        emit_poly(s, wpts, (esx, esy, esz), uvs, mat, cols, NEAR, [(esx, 0.0, 0.0), (0.0, esy, 0.0), (0.0, 0.0, esz)])
    if 1 in lods:
        s.box(center, size, mat, tint, FAR, step=far_step)


def timber(s, a, b, wide, high, mat=DARK, tint=None, lods=BOTH, bevel=0.22, segs=None, bend=0.011, twist=0.022,
           taper=0.0, ao_ends=0.80, cap_bevel=True):
    """Viga de madera con sección octogonal biselada, normales ponderadas en cantos, ligera curvatura/torsión
    orgánica, chaflán en puntas y oscurecimiento AO en los extremos/juntas."""
    a, b = Vector(a), Vector(b)
    d = b - a
    L = d.length
    if L < 1e-4:
        return
    tint = tint or s.tint(0.08)
    if 0 in lods:
        z = d / L
        ref = Vector((0, 1, 0)) if abs(z.y) < 0.95 else Vector((1, 0, 0))
        x = ref.cross(z).normalized()
        y = z.cross(x)
        hw, hh = wide / 2, high / 2
        bw = min(hw * bevel, hh * bevel, 0.032)
        iw, ih = hw - bw, hh - bw
        # Perfil de 8 vértices (CCW mirando desde +z) con sus normales de cara.
        prof = [
            (hw, -ih, 1.0, 0.0),
            (hw, ih, 1.0, 0.0),
            (iw, hh, 0.0, 1.0),
            (-iw, hh, 0.0, 1.0),
            (-hw, ih, -1.0, 0.0),
            (-hw, -ih, -1.0, 0.0),
            (-iw, -hh, 0.0, -1.0),
            (iw, -hh, 0.0, -1.0),
        ]
        # Perímetro acumulado para UV sin estiramiento.
        u_acc = [0.0]
        for i in range(8):
            p0, p1 = prof[i], prof[(i + 1) % 8]
            u_acc.append(u_acc[-1] + math.hypot(p1[0] - p0[0], p1[1] - p0[1]))
        off_u = s.rng.random()
        off_v = s.rng.random()
        seed_v = a.x * 13.7 + a.y * 7.3 + a.z * 19.1 + b.x * 5.1 + b.z * 3.7
        n_segs = segs if segs is not None else max(2, min(3, math.ceil(L / 1.8)))
        cb = min(bw * 0.72, L * 0.07) if (cap_bevel and L > 0.14 and bw > 0.002) else 0.0
        # Anillos: (t, shrink_xy, mode) donde mode: -1 punta inicial, 0 cuerpo, +1 punta final.
        ts = []
        if cb > 0.0:
            dt = cb / L
            ts.append((0.0, cb, -1))
            ts.append((dt, 0.0, 0))
            for k in range(1, n_segs):
                ts.append((lerp(dt, 1.0 - dt, k / n_segs), 0.0, 0))
            ts.append((1.0 - dt, 0.0, 0))
            ts.append((1.0, cb, 1))
        else:
            for k in range(n_segs + 1):
                ts.append((k / n_segs, 0.0, 0))

        rings_p = []
        rings_n = []
        rings_c = []
        for t, shrink, mode in ts:
            env = math.sin(math.pi * t)
            dx = bend * env * math.sin(seed_v + t * 3.7)
            dy = bend * env * math.cos(seed_v * 1.3 + t * 4.1)
            ang = twist * env * math.sin(seed_v * 0.7 + t * 2.4)
            sc = (1.0 + 0.032 * env * math.sin(seed_v * 2.1 + t * 5.3)) * (1.0 + taper * (t - 0.5))
            ca, sa = math.cos(ang), math.sin(ang)
            rx = x * ca + y * sa
            ry = -x * sa + y * ca
            center = a + z * (t * L) + x * dx + y * dy
            end_k = lerp(ao_ends, 1.0, min(1.0, min(t, 1.0 - t) / 0.16))
            c_ring = _mul_c(tint, end_k)
            rp, rn = [], []
            for px, py, nx, ny in prof:
                if shrink > 0.0:
                    sx_p = px - math.copysign(min(abs(px), shrink), px)
                    sy_p = py - math.copysign(min(abs(py), shrink), py)
                else:
                    sx_p, sy_p = px, py
                rp.append(center + rx * (sx_p * sc) + ry * (sy_p * sc))
                rn.append((rx * nx + ry * ny).normalized())
            rings_p.append(rp)
            rings_n.append(rn)
            rings_c.append(c_ring)

        for r_idx in range(len(ts) - 1):
            t0, _, m0 = ts[r_idx]
            t1, _, m1 = ts[r_idx + 1]
            v0, v1 = off_v + t0 * L * UV, off_v + t1 * L * UV
            c0, c1 = rings_c[r_idx], rings_c[r_idx + 1]
            for i in range(8):
                j = (i + 1) % 8
                p00, p01 = rings_p[r_idx][i], rings_p[r_idx][j]
                p11, p10 = rings_p[r_idx + 1][j], rings_p[r_idx + 1][i]
                n00 = (-z if m0 == -1 else rings_n[r_idx][i])
                n01 = (-z if m0 == -1 else rings_n[r_idx][j])
                n11 = (z if m1 == 1 else rings_n[r_idx + 1][j])
                n10 = (z if m1 == 1 else rings_n[r_idx + 1][i])
                face_n = (rings_n[r_idx][i] + rings_n[r_idx][j]).normalized()
                if m0 == -1:
                    face_n = (face_n - z).normalized()
                elif m1 == 1:
                    face_n = (face_n + z).normalized()
                u0, u1 = off_u + u_acc[i] * UV, off_u + u_acc[i + 1] * UV
                emit_poly(s, [p00, p01, p11, p10], face_n, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)],
                          mat, [c0, c0, c1, c1], NEAR, [n00, n01, n11, n10])

        # Tapas octogonales en las dos puntas.
        for r_idx, sg in ((0, -1), (len(ts) - 1, 1)):
            pts = rings_p[r_idx]
            uvs = [(off_u + px * UV, off_v + py * UV) for px, py, _, _ in prof]
            emit_poly(s, pts, z * sg, uvs, mat, [rings_c[r_idx]] * 8, NEAR)
    if 1 in lods:
        s.beam(a, b, wide, high, mat, tint, FAR)


def round_pole(s, a, b, r0, r1=None, mat="bark_log", tint=None, lods=BOTH, sides=12, segs=4, bend=0.014,
               rough=0.05, ao_ends=0.84, caps=True, end_mat=None, end_tint=None):
    """Palo o tronco redondo suave con leve curvatura orgánica, irregularidad y puntas biseladas."""
    a, b = Vector(a), Vector(b)
    d = b - a
    L = d.length
    if L < 1e-4:
        return
    r1 = r0 if r1 is None else r1
    tint = tint or s.tint(0.12, 0.94)
    if 0 in lods:
        z = d / L
        x = z.orthogonal().normalized()
        y = z.cross(x)
        seed_v = a.x * 11.3 + a.y * 5.9 + a.z * 17.7 + b.z * 2.3
        around = max(1, round(2 * math.pi * max(r0, r1) * UV)) if max(r0, r1) > 0.16 else 2 * math.pi * max(r0, r1) * UV
        us = [i / sides for i in range(sides + 1)]
        vs = [k / segs for k in range(segs + 1)]

        def fn(u, v):
            ang = 2 * math.pi * u
            env = math.sin(math.pi * v)
            c = a.lerp(b, v) + x * (bend * env * math.sin(seed_v + v * 3.5)) + y * (bend * env * math.cos(seed_v * 1.4 + v * 3.9))
            rad = lerp(r0, r1, v) * (1.0 + rough * (0.4 + 0.6 * env) * math.sin(ang * 3.0 + v * 6.0 + seed_v))
            return c + (x * math.cos(ang) + y * math.sin(ang)) * rad

        def tone(u, v, _p):
            k = lerp(ao_ends, 1.0, min(1.0, min(v, 1.0 - v) / 0.18))
            return _mul_c(tint, k)

        surf(s, fn, us, vs, mat, tone, NEAR, lambda u, v, _p: (u * around, v * L * UV), flip=False, smooth=True)
        if caps:
            c_mat = end_mat or mat
            c_tint = end_tint or _mul_c(tint, ao_ends)
            for v_end, sg in ((0.0, -1), (1.0, 1)):
                pts = [fn(i / sides, v_end) for i in range(sides)]
                rr = r0 if sg < 0 else r1
                uvs = [(math.cos(2 * math.pi * i / sides) * rr * UV, math.sin(2 * math.pi * i / sides) * rr * UV) for i in range(sides)]
                emit_poly(s, pts, z * sg, uvs, c_mat, [c_tint] * sides, NEAR)
    if 1 in lods:
        s.tube(a, b, r0, r1, sides=max(5, sides // 2), mat=mat, tint=tint, caps=caps, lods=FAR)


def smooth_tube_path(s, pts, r, sides=8, mat=IRON, tint=(0.45, 0.44, 0.42), lods=NEAR, caps=False):
    """Tubo continuo con transporte paralelo a lo largo de una polilínea suave (sin quiebres ni huecos)."""
    vpts = [Vector(p) for p in pts]
    if len(vpts) < 2:
        return
    # Longitud acumulada y tangentes suavizadas.
    arc = [0.0]
    for p0, p1 in zip(vpts, vpts[1:]):
        arc.append(arc[-1] + (p1 - p0).length)
    if arc[-1] < 1e-5:
        return
    tans = []
    for i in range(len(vpts)):
        if i == 0:
            t = vpts[1] - vpts[0]
        elif i == len(vpts) - 1:
            t = vpts[-1] - vpts[-2]
        else:
            t = vpts[i + 1] - vpts[i - 1]
        tans.append(t.normalized() if t.length > 1e-8 else Vector((0, 1, 0)))
    # Marco ortonormal por transporte paralelo.
    xs = [tans[0].orthogonal().normalized()]
    ys = [tans[0].cross(xs[0]).normalized()]
    for i in range(1, len(vpts)):
        xi = xs[-1] - tans[i] * xs[-1].dot(tans[i])
        if xi.length < 1e-6:
            xi = tans[i].orthogonal()
        xi.normalize()
        xs.append(xi)
        ys.append(tans[i].cross(xi).normalized())

    for lod in lods:
        n = sides if lod == 0 else max(4, sides // 2)
        step_i = 1 if lod == 0 else max(1, (len(vpts) - 1) // 4)
        idxs = list(range(0, len(vpts), step_i))
        if idxs[-1] != len(vpts) - 1:
            idxs.append(len(vpts) - 1)
        us = [i / n for i in range(n + 1)]
        vs = list(range(len(idxs)))
        around = 2 * math.pi * r * UV

        def fn(u, v_i):
            k = idxs[int(v_i)]
            ang = 2 * math.pi * u
            return vpts[k] + (xs[k] * math.cos(ang) + ys[k] * math.sin(ang)) * r

        surf(s, fn, us, vs, mat, tint, (lod,), lambda u, v_i, _p: (u * around, arc[idxs[int(v_i)]] * UV), flip=False, smooth=True)
        if caps:
            for idx, sg in ((0, -1), (len(vpts) - 1, 1)):
                cpts = [vpts[idx] + (xs[idx] * math.cos(2 * math.pi * i / n) + ys[idx] * math.sin(2 * math.pi * i / n)) * r for i in range(n)]
                uvs = [(math.cos(2 * math.pi * i / n) * r * UV, math.sin(2 * math.pi * i / n) * r * UV) for i in range(n)]
                emit_poly(s, cpts, tans[idx] * sg, uvs, mat, [tint] * n, (lod,))


def smooth_cable(s, a, b, sag=0.3, r=0.012, segs=9, sides=6, mat=IRON, tint=(0.45, 0.44, 0.42), lods=NEAR, sway=0.0):
    """Cable o soga con catenaria continua suave (sin facetas quebradas)."""
    a, b = Vector(a), Vector(b)
    d = b - a
    side = Vector((-d.z, 0, d.x))
    side = side.normalized() if side.length > 1e-6 else Vector((1, 0, 0))
    pts = []
    for i in range(segs + 1):
        t = i / segs
        p = a.lerp(b, t) - Vector((0, sag * 4 * t * (1 - t), 0)) + side * (sway * math.sin(math.pi * t))
        pts.append(p)
    smooth_tube_path(s, pts, r, sides=sides, mat=mat, tint=tint, lods=lods, caps=False)


def wt_cloth(s, fn, nu, nv, mat=CANVAS, tint=(0.6, 0.62, 0.5), lods=BOTH, keep=None, thick=0.013, fold_ao=None):
    """Lona/tela suave de alta resolución vista de los dos lados: el dorso se desplaza por la normal local
    de cada vértice (nunca atraviesa la cara frontal)."""
    uv = lambda u, v, w: ((w.x + w.y * 0.3) * UV, (w.z + w.y) * UV)
    for lod in lods:
        a = nu if lod == 0 else max(2, nu // 4)
        b = nv if lod == 0 else max(2, nv // 4)
        us = [i / a for i in range(a + 1)]
        vs = [k / b for k in range(b + 1)]
        P = [[Vector(fn(u, v)) for v in vs] for u in us]
        N = []
        for i in range(a + 1):
            row_n = []
            for k in range(b + 1):
                du = P[min(i + 1, a)][k] - P[max(i - 1, 0)][k]
                dv = P[i][min(k + 1, b)] - P[i][max(k - 1, 0)]
                nn = du.cross(dv)
                if nn.length < 1e-9:
                    nn = Vector((0, 1, 0))
                row_n.append(nn.normalized())
            N.append(row_n)

        def tone_front(u, v, p):
            k = fold_ao(u, v, p) if (fold_ao and lod == 0) else 1.0
            return _mul_c(tint, k)

        def tone_back(u, v, p):
            k = (fold_ao(u, v, p) if (fold_ao and lod == 0) else 1.0) * 0.78
            return _mul_c(tint, k)

        kp = keep if lod == 0 else None
        surf(s, lambda u, v: P[round(u * a)][round(v * b)], us, vs, mat, tone_front, (lod,), uv, kp, flip=False, smooth=True)
        surf(s, lambda u, v: P[round(u * a)][round(v * b)] - N[round(u * a)][round(v * b)] * thick, us, vs, mat, tone_back, (lod,), uv, kp, flip=True, smooth=True)


def wt_corrugated_sheet(s, o, u, v, mat=None, tint=None, lods=BOTH, curl=0.0, warp=0.008, rows=2, rim=True,
                        screws=False, force_up=False):
    """Chapa acanalada con onda sinusoidal real (4 muestras por onda), normales suaves, sombreado AO en valles,
    espesor visible en el borde del alero y tornillos opcionales."""
    o, u, v = Vector(o), Vector(u), Vector(v)
    n = u.cross(v)
    if n.length < 1e-8:
        return
    n.normalize()
    if force_up and n.y < 0:
        o = o + u
        u = -u
        n = -n
    mat = mat or s.pick_sheet()
    tint = tint or s.tint(0.15)
    first = s.rng.randrange(19)
    v0 = s.rng.random()
    corner = s.rng.random()
    seed_w = o.x * 3.1 + o.z * 4.7 + first
    w, L = u.length, v.length
    waves = w / WAVE

    if 0 in lods:
        cols = max(8, round(waves * 4))
        eff_rows = rows if (curl > 1e-4 or warp > 0.010) else 1
        us = [i / cols for i in range(cols + 1)]
        vs = [k / eff_rows for k in range(eff_rows + 1)]

        def lift_at(a, b):
            phase = a * waves * 2 * math.pi
            wave = WAVE_DEEP * math.cos(phase)
            c_lift = curl * max(0.0, b - 0.55) ** 2 * 5.0 * (a if corner > 0.5 else 1.0 - a)
            w_dent = warp * math.sin(a * 4.5 + seed_w) * math.sin(b * math.pi)
            return wave + c_lift + w_dent

        def top_fn(a, b):
            return o + u * a + v * b + n * lift_at(a, b)

        def top_tone(a, b, _p):
            crest = 0.5 + 0.5 * math.cos(a * waves * 2 * math.pi)
            k = (0.89 + 0.13 * crest) * lerp(0.90, 1.0, min(1.0, b / 0.18))
            return _mul_c(tint, k)

        uv_fn = lambda a, b, _p: (first * WAVE * UV + a * w * UV, v0 + b * L * UV)
        surf(s, top_fn, us, vs, mat, top_tone, NEAR, uv_fn, flip=False, smooth=True)
        # Cara inferior liviana sin atravesar la onda superior.
        cols_b = max(4, round(waves))
        usb = [i / cols_b for i in range(cols_b + 1)]
        surf(s, lambda a, b: top_fn(a, b) - n * 0.012, usb, [0.0, 1.0], mat, _mul_c(tint, 0.78), NEAR, uv_fn, flip=True, smooth=True)

        # Espesor visible en el borde inferior (alero) siguiendo la onda sinusoidal.
        if rim:
            dn = v.normalized()
            for i in range(cols):
                a0, a1 = us[i], us[i + 1]
                t0, t1 = top_fn(a0, 1.0), top_fn(a1, 1.0)
                b0, b1 = t0 - n * 0.012, t1 - n * 0.012
                c_rim = _mul_c(tint, 0.72)
                emit_poly(s, [t0, t1, b1, b0], dn, [(a0 * w * UV, 0.0), (a1 * w * UV, 0.0), (a1 * w * UV, 0.02), (a0 * w * UV, 0.02)],
                          mat, [c_rim] * 4, NEAR)

        # Tornillos sobre las crestas en las correas.
        if screws and w > 0.35 and L > 0.8:
            n_waves = max(1, int(waves))
            for kb in (0.14, 0.86):
                for wi in range(2, n_waves, 4):
                    a = wi / waves
                    if a >= 0.94:
                        continue
                    sp = top_fn(a, kb)
                    s.tube(sp - n * 0.002, sp + n * 0.010, 0.011, 0.009, sides=4, mat=IRON, tint=(0.38, 0.36, 0.34), caps=True, lods=NEAR)

    if 1 in lods:
        uv4 = [(first * WAVE * UV, v0), (first * WAVE * UV + w * UV, v0), (first * WAVE * UV + w * UV, v0 + L * UV), (first * WAVE * UV, v0 + L * UV)]
        s.poly([o, o + u, o + u + v, o + v], n, uv4, mat, tint, FAR)
        s.poly([q - n * 0.012 for q in (o, o + u, o + u + v, o + v)], -n, uv4, mat, _mul_c(tint, 0.8), FAR)


def wt_tin_roof(s, o, along, down, rust=0.6, missing=0.0, skip=(), length=2.4, width=0.84):
    """Faldón de chapas sinusoidales encimadas (misma grilla de `skip` que `tin_roof`)."""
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
            p = o + ua * i + da * k + n * (0.018 * (rows - k) + 0.010 * (i % 2) + s.rng.uniform(0, 0.004)) + dd * slip
            curl = s.rng.uniform(0.015, 0.085) if (k == rows - 1 and s.rng.random() < 0.35) else 0.0
            wt_corrugated_sheet(
                s, p,
                ua * 1.06 + dd * s.rng.uniform(-0.010, 0.010),
                da * (1 + 0.12 / da.length),
                s.pick_sheet(rust),
                curl=curl,
                warp=0.007,
                rows=2,
                rim=(k == rows - 1),
                screws=True,
                force_up=True,
            )


def wt_ridge_cap(s, x0, x1, y, half_z=0.25, drop=0.11, sections=4, mat="corrugated_grey"):
    """Cumbrera metálica curva en secciones solapadas con remaches."""
    sec_len = (x1 - x0) / sections
    for i in range(sections):
        xa = x0 + i * sec_len - 0.03
        xb = x0 + (i + 1) * sec_len + 0.03
        lift = 0.008 * (i % 2)
        tint = s.tint(0.10, 0.78)
        # Perfil arqueado transversal en Z (7 puntos).
        prof = [
            (-half_z, -drop - 0.012),
            (-half_z * 0.92, -drop + 0.004),
            (-half_z * 0.45, -drop * 0.35),
            (0.0, 0.018),
            (half_z * 0.45, -drop * 0.35),
            (half_z * 0.92, -drop + 0.004),
            (half_z, -drop - 0.012),
        ]
        if True:
            us = [0.0, 0.5, 1.0]
            vs = list(range(len(prof)))

            def fn(u, v_i):
                zz, dy = prof[int(v_i)]
                return (lerp(xa, xb, u), y + dy + lift, zz)

            surf(s, fn, us, vs, mat, tint, NEAR, lambda u, v_i, p: (p.x * UV, p.z * UV), flip=False, smooth=True)
            surf(s, lambda u, v_i: (fn(u, v_i)[0], fn(u, v_i)[1] - 0.009, fn(u, v_i)[2]), [0.0, 1.0], vs, mat, _mul_c(tint, 0.75), NEAR, lambda u, v_i, p: (p.x * UV, p.z * UV), flip=True, smooth=True)
            # Dos faldones livianos para LOD1.
            for e in (-1, 1):
                pts = [(xa, y + 0.01, 0.0), (xb, y + 0.01, 0.0), (xb, y - drop, e * half_z), (xa, y - drop, e * half_z)]
                emit_poly(s, pts, (0, 1, e * 0.4), [(p[0] * UV, p[2] * UV) for p in pts], mat, [tint] * 4, FAR)
            # Tornillos sobre los bordes de la cumbrera.
            for sx in (lerp(xa, xb, 0.22), lerp(xa, xb, 0.78)):
                for e in (-1, 1):
                    s.tube((sx, y - drop * 0.78 + lift, e * half_z * 0.78), (sx, y - drop * 0.78 + lift + 0.012, e * half_z * 0.78), 0.011, 0.009, sides=6, mat=IRON, tint=(0.36, 0.34, 0.34), lods=NEAR)


# --- Reemplazos locales de arquitectura y mobiliario (idéntico choque `s.solid`, geometría biselada/suave) -----------------
def _jagged_end(s, x_base, y_top, z_c, thick, w_plank, direction, mat, tint, along="x"):
    """Punta astillada e irregular al borde de un agujero roto del balcón (solo visual NEAR)."""
    j_len = s.rng.uniform(0.06, 0.19)
    for k in range(2):
        sub_l = j_len * s.rng.uniform(0.42, 1.08)
        sub_w = w_plank * 0.44
        off = w_plank * (-0.24 if k == 0 else 0.24)
        if along == "x":
            c = (x_base + direction * sub_l * 0.45, y_top - thick * 0.52, z_c + off)
            bevel_box(s, c, (sub_l, thick * 0.85, sub_w), mat, _mul_c(tint, 0.94), NEAR, bevel=0.006)
        else:
            c = (z_c + off, y_top - thick * 0.52, x_base + direction * sub_l * 0.45)
            bevel_box(s, c, (sub_w, thick * 0.85, sub_l), mat, _mul_c(tint, 0.94), NEAR, bevel=0.006)


def wt_deck(s, x0, x1, z0, z1, y, along="x", wide=0.22, thick=0.05, holes=(), mat=PLANK, base=0.95, missing=0.0,
            solid=0.16, far=True, jagged_holes=()):
    """Piso de tablones individuales con canto biselado, separación visible, leve desnivel y puntas rotas astilladas.
    Emite exactamente las mismas cajas `s.solid` que `parts_monte.deck`."""
    lo, hi = (z0, z1) if along == "x" else (x0, x1)
    n = max(1, round((hi - lo) / wide))
    w = (hi - lo) / n
    jagged_set = set(jagged_holes)
    for i in range(n):
        c = lo + (i + 0.5) * w
        if s.rng.random() < missing:
            continue
        near, far_end = (x0, x1) if along == "x" else (z0, z1)
        joined = [(near, far_end, False, False)]
        for hi_idx, h in enumerate(holes):
            across, run = (h[2:], h[:2]) if along == "x" else (h[:2], h[2:])
            is_jag = hi_idx in jagged_set
            if across[0] < c < across[1]:
                nxt = []
                for a, b, ja, jb in joined:
                    if run[0] > a and min(b, run[0]) - a > 0.05:
                        nxt.append((a, min(b, run[0]), ja, jb or (is_jag and run[0] < b)))
                    if max(a, run[1]) < b and b - max(a, run[1]) > 0.05:
                        nxt.append((max(a, run[1]), b, ja or (is_jag and run[1] > a), jb))
                joined = nxt
        for a, b, ja, jb in joined:
            e0 = a if a == near else a + s.rng.uniform(-0.10, 0.02)
            e1 = b if b == far_end else b + s.rng.uniform(-0.02, 0.10)
            m, size = (e0 + e1) / 2, e1 - e0
            dy = -s.rng.uniform(0.0, 0.011)
            th = thick * s.rng.uniform(0.92, 1.06)
            t_col = hue(s, 0.14, base)
            at = (m, y - th / 2 + dy, c) if along == "x" else (c, y - th / 2 + dy, m)
            tilt = s.rng.uniform(-0.012, 0.012)
            s.push(at[0], at[1], at[2], 0.0, tilt if along == "x" else 0.0, 0.0 if along == "x" else tilt)
            sz = (size, th, w - 0.015) if along == "x" else (w - 0.015, th, size)
            bevel_box(s, (0, 0, 0), sz, mat, t_col, NEAR, bevel=0.009, ao_bot=0.80, ao_top=1.0)
            s.pop()
            if ja:
                _jagged_end(s, e0, y + dy, c, th, w - 0.015, -1, mat, t_col, along=along)
            if jb:
                _jagged_end(s, e1, y + dy, c, th, w - 0.015, 1, mat, t_col, along=along)
    for a, b, c, d in cut_floor(x0, x1, z0, z1, holes):
        if far:
            s.box(((a + b) / 2, y - thick / 2, (c + d) / 2), (b - a, thick, d - c), mat, flat(base), FAR)
        if solid:
            s.solid(((a + b) / 2, y - solid / 2, (c + d) / 2), (b - a, solid, d - c))


def wt_plank_wall(s, a, b, y0, y1, holes=(), top=None, wide=0.22, thick=0.038, mat=PLANK, base=0.95, missing=0.0,
                  solid=True, trim=DARK, lods=BOTH):
    """Pared de tablas verticales individuales biseladas con separación chica, leve alabeo, grosor variable,
    marcos biselados y sombreado AO en base y alero. Emite idénticos `s.solid` que `parts_monte.plank_wall`."""
    L = math.hypot(b[0] - a[0], b[1] - a[1])
    roof = top or (lambda _x: y1)
    s.push(a[0], 0, a[1], heading(a, b))
    marks = sorted({0.0, L, *[x for h in holes for x in (h[0], h[2])]})
    for m0, m1 in zip(marks, marks[1:]):
        n = max(1, round((m1 - m0) / wide))
        for i in range(n):
            x0, x1 = lerp(m0, m1, i / n), lerp(m0, m1, (i + 1) / n)
            c = (x0 + x1) / 2
            spans = [(y0, roof(c))]
            for h in holes:
                if h[0] < c < h[2]:
                    spans = [q for lo, hi in spans for q in ((lo, min(hi, h[1])), (max(lo, h[3]), hi)) if q[1] - q[0] > 0.05]
            for lo, hi in spans:
                if s.rng.random() < missing:
                    continue
                bw = (x1 - x0) - s.rng.uniform(0.008, 0.013)
                bh = (hi - lo) - s.rng.uniform(0.0, 0.025)
                bt = thick * s.rng.uniform(0.86, 1.18)
                dz = s.rng.uniform(-0.007, 0.007)
                warp_tilt = s.rng.uniform(-0.012, 0.012)
                t_col = hue(s, 0.15, base)
                ao_b = 0.78 if abs(lo - y0) < 0.08 else 0.90
                ao_t = 0.80 if abs(hi - roof(c)) < 0.12 else 0.92
                s.push(c, (lo + hi) / 2, dz, 0.0, warp_tilt, s.rng.uniform(-0.005, 0.005))
                bevel_box(s, (0, 0, 0), (bw, bh, bt), mat, t_col, NEAR, bevel=0.007, ao_bot=ao_b, ao_top=ao_t)
                s.pop()
    if 1 in lods:
        for x0, lo, x1, hi in rects(L, y0, y1, holes):
            if top and hi == y1:
                pts = [(x0, lo), (x1, lo), (x1, roof(x1))] + [(L / 2, roof(L / 2))] * (x0 < L / 2 < x1) + [(x0, roof(x0))]
                for e in (-1, 1):
                    s.poly([(x, y, e * thick / 2) for x, y in pts], (0, 0, e), [(x * UV, y * UV) for x, y in pts], mat, flat(base), FAR)
            else:
                s.box(((x0 + x1) / 2, (lo + hi) / 2, 0), (x1 - x0, hi - lo, thick), mat, flat(base), FAR)
    if trim:
        for h in holes:
            for y in (h[1], h[3]):
                if y > y0 + 0.05:
                    bevel_box(s, ((h[0] + h[2]) / 2, y, 0), (h[2] - h[0] + 0.18, 0.085, thick + 0.085), trim, s.tint(0.08, 0.90), NEAR, bevel=0.011, ao_bot=0.84)
            for x in (h[0], h[2]):
                bevel_box(s, (x, (max(h[1], y0) + h[3]) / 2, 0), (0.085, h[3] - max(h[1], y0) + 0.02, thick + 0.085), trim, s.tint(0.08, 0.90), NEAR, bevel=0.011, ao_bot=0.84)
    if solid:
        if top is None:
            for x0, lo, x1, hi in rects(L, y0, y1, holes):
                s.solid(((x0 + x1) / 2, (lo + hi) / 2, 0), (x1 - x0, hi - lo, 0.12))
        else:
            step = min(0.21, 0.15)
            n_s = max(2, math.ceil(L / step))
            xs = sorted({0.0, L, *(L * i / n_s for i in range(1, n_s)), *(min(max(x, 0.0), L) for h in holes for x in (h[0], h[2]))})
            ys = [max(y0, roof(x)) for x in xs]
            y_min, y_max = min(ys), max(ys)
            if y_min - y0 > 0.04:
                for x0, lo, x1, hi in rects(L, y0, y_min, holes):
                    s.solid(((x0 + x1) / 2, (lo + hi) / 2, 0), (x1 - x0, hi - lo, 0.12))
            if y_max - y_min > 0.05:
                bands = max(1, min(6, math.ceil((y_max - y_min) / 0.4)))
                for k in range(bands):
                    b0 = lerp(y_min, y_max, k / bands)
                    b1 = lerp(y_min, y_max, (k + 1) / bands)
                    bm = (b0 + b1) / 2
                    top_lo = max(y0, b0)
                    if b1 - top_lo <= 0.04:
                        continue
                    runs = []
                    for x0, x1 in zip(xs, xs[1:]):
                        if x1 - x0 < 1e-4:
                            continue
                        t0, t1 = max(y0, roof(x0)), max(y0, roof(x1))
                        tm = max(y0, roof((x0 + x1) / 2))
                        if t0 >= bm and t1 >= bm:
                            seg = (x0, x1)
                        elif t0 >= bm or t1 >= bm:
                            xc = lerp(x0, x1, (bm - t0) / (t1 - t0))
                            seg = (x0, xc) if t0 >= bm else (xc, x1)
                        elif tm >= bm:
                            seg = (x0, x1)
                        else:
                            continue
                        if runs and abs(runs[-1][1] - seg[0]) < 1e-3:
                            runs[-1] = (runs[-1][0], seg[1])
                        else:
                            runs.append(seg)
                    for xa, xb in runs:
                        if xb - xa <= 0.04:
                            continue
                        local_holes = [(max(0.0, h[0] - xa), h[1], min(xb - xa, h[2] - xa), h[3]) for h in holes if h[2] > xa and h[0] < xb and h[3] > top_lo and h[1] < b1]
                        for rx0, rlo, rx1, rhi in rects(xb - xa, top_lo, b1, local_holes):
                            s.solid((xa + (rx0 + rx1) / 2, (rlo + rhi) / 2, 0), (rx1 - rx0, rhi - rlo, 0.12))
    s.pop()


def wt_window(s, a, b, y0, y1, cols=3, rows=2, broken=0.45, mat=DARK):
    """Ventana con marco y parteluces biselados + vidrios rotos."""
    a, b = Vector((a[0], y0, a[1])), Vector((b[0], y0, b[1]))
    d = b - a
    up = Vector((0, y1 - y0, 0))
    n = d.cross(up).normalized()
    for i in range(cols + 1):
        k = 0.072 if i in (0, cols) else 0.036
        timber(s, a + d * (i / cols), a + d * (i / cols) + up, k, k, mat, lods=BOTH if k > 0.05 else NEAR, bevel=0.25, segs=1, bend=0.0, twist=0.0, ao_ends=0.84, cap_bevel=False)
    for i in range(rows + 1):
        k = 0.072 if i in (0, rows) else 0.036
        timber(s, a + up * (i / rows), b + up * (i / rows), k, k, mat, lods=BOTH if k > 0.05 else NEAR, bevel=0.25, segs=1, bend=0.0, twist=0.0, ao_ends=0.84, cap_bevel=False)
    for i in range(cols):
        for k in range(rows):
            p = [a + d * (x / cols) + up * (y / rows) for x, y in ((i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1))]
            uv = [(s.rng.random() * 0.01 + q.x * UV + q.z * UV, q.y * UV) for q in p]
            r = s.rng.random()
            if r < broken * 0.4:
                continue
            if r < broken:
                j = s.rng.randrange(4)
                q, prev, nxt = p[j], p[j - 1], p[(j + 1) % 4]
                e, f = s.rng.uniform(0.35, 0.95), s.rng.uniform(0.35, 0.95)
                m = q + (prev - q) * e * 0.45 + (nxt - q) * f * 0.4
                p = [q, q.lerp(nxt, f), m, q.lerp(prev, e)]
                uv = [(v.x * UV + v.z * UV, v.y * UV) for v in p]
            s.poly(p, n, uv, "glass_dirty", (1, 1, 1), NEAR)
    s.poly([a, b, b + up, a + up], n, [(0, 0), (1, 0), (1, 1), (0, 1)], "glass_dirty", (1, 1, 1), FAR)


def wt_plank_door(s, hinge, width, high, angle, y=0.0, mat=PLANK, solid=True):
    """Puerta de tablas individuales biseladas, travesaños y riostra Z biselados. Idéntico `s.solid` que `s.plank_door`."""
    s.push(hinge[0], y, hinge[1], angle)
    count = max(3, round(width / 0.155))
    for i in range(count):
        w = width / count
        bevel_box(s, ((i + 0.5) * w, high / 2 + s.rng.uniform(-0.008, 0.008), 0), (w - 0.007, high - s.rng.uniform(0.015, 0.04), 0.032), mat, s.tint(0.14), NEAR, bevel=0.006, ao_bot=0.80)
    s.box((width / 2, high / 2, 0), (width, high, 0.03), mat, lods=FAR)
    for yy in (0.25, high - 0.3):
        bevel_box(s, (width / 2, yy, 0.031), (width * 0.96, 0.12, 0.028), mat, s.tint(0.10, 0.85), NEAR, bevel=0.006)
    timber(s, (0.06, 0.3, 0.032), (width - 0.08, high - 0.36, 0.032), 0.028, 0.11, mat, s.tint(0.10, 0.86), NEAR, bevel=0.22, segs=2, bend=0.003)
    bevel_box(s, (width - 0.09, high * 0.48, 0.035), (0.03, 0.16, 0.05), IRON, (0.46, 0.42, 0.38), NEAR, bevel=0.006)
    if solid:
        s.solid((width / 2, high / 2, 0), (width, high, 0.08))
    s.pop()


def wt_rail(s, points, y, high=1.0, gap=1.4, solid=True, mat=DARK, size=0.08, mids=1, lean=0.0):
    """Baranda de postes biselados y pasamanos redondeado suave. Idéntico `s.solid` que `parts_monte.rail`."""
    for a, b in zip(points, points[1:]):
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        s.push(a[0], y, a[1], heading(a, b))
        n = max(1, round(L / gap))
        for i in range(n + 1):
            px = L * i / n
            timber(s, (px, -0.05, 0), (px, high, lean), size, size, mat, s.tint(0.08, 0.95), NEAR, bevel=0.26, segs=1, bend=0.004, ao_ends=0.78, cap_bevel=False)
        timber(s, (-0.06, high, lean), (L + 0.06, high + s.rng.uniform(-0.025, 0.025), lean), size * 1.22, size * 0.78, mat, s.tint(0.08, 0.96), BOTH, bevel=0.34, segs=max(2, round(L / 1.4)), bend=0.008, ao_ends=0.84)
        for k in range(mids):
            q = high * (k + 1) / (mids + 1)
            timber(s, (0, q, 0.03), (L, q + s.rng.uniform(-0.025, 0.025), 0.03), size * 0.52, size * 0.95, mat, s.tint(0.08, 0.90), BOTH if k == 0 else NEAR, bevel=0.26, segs=max(1, round(L / 1.8)), bend=0.005, ao_ends=0.84, cap_bevel=False)
        if solid:
            s.solid((L / 2, high / 2, 0), (L, high, 0.08), open=True)
        s.pop()


def wt_stairs(s, x, y, z, yaw, n, rise, run, wide, rails=(1, 1), mat=PLANK, frame=DARK, solid=0.2):
    """Tramo de escalera con escalones biselados, zancas y pasamanos suaves. Idéntico `s.solid` que `parts_monte.stairs`."""
    s.push(x, y, z, yaw)
    up, far = (n + 1) * rise, n * run
    for i in range(n):
        bevel_box(s, (0, (i + 1) * rise - 0.025, -(i + 0.5) * run), (wide - 0.02, 0.05, run + 0.03), mat, hue(s, 0.12, 0.98), BOTH, bevel=0.010, ao_bot=0.76, ao_top=1.0)
    for i in range(n):
        s.solid((0, (i + 1) * rise - solid / 2, -(i + 0.5) * run), (wide, solid, run))
    for e, on in zip((-1, 1), rails):
        q = e * (wide / 2 + 0.02)
        timber(s, (q, rise * 0.35 - 0.12, 0.10), (q, up - rise * 0.6, -far), 0.055, 0.24, frame, s.tint(0.08, 0.94), BOTH, bevel=0.20, segs=2, bend=0.005, ao_ends=0.80, cap_bevel=False)
        if not on:
            continue
        timber(s, (q, rise + 0.95, 0.0), (q, up + 0.95 - rise * 0.4, -far), 0.072, 0.072, frame, s.tint(0.08, 0.96), BOTH, bevel=0.35, segs=2, bend=0.006, ao_ends=0.84)
        timber(s, (q, rise + 0.50, 0.0), (q, up + 0.50 - rise * 0.4, -far), 0.038, 0.09, frame, s.tint(0.08, 0.90), NEAR, bevel=0.24, segs=1, bend=0.004, ao_ends=0.84, cap_bevel=False)
        for t in (0.03, 0.5, 0.97):
            timber(s, (q, up * t, -far * t), (q, rise + (up - rise * 1.4) * t + 0.97, -far * t), 0.072, 0.072, frame, s.tint(0.08, 0.92), NEAR, bevel=0.26, segs=1, bend=0.003, ao_ends=0.78, cap_bevel=False)
        k = max(1, round(far / 0.9))
        for i in range(k):
            lo, hi = rise + (up - rise) * i / k, rise + (up - rise) * (i + 1) / k
            s.solid((q, (lo + hi + 0.75) / 2, -far * (i + 0.5) / k), (0.07, hi - lo + 0.95, far / k), open=True)
    s.pop()


def wt_table(s, x, y, z, w=1.4, d=0.75, h=0.78, yaw=0.0, base=0.9, solid=True):
    """Mesa de tablones biselados con patas y travesaños biselados. Idéntico `s.solid` que `parts_monte.table`."""
    s.push(x, y, z, yaw)
    n = max(3, round(d / 0.19))
    for i in range(n):
        bevel_box(s, (0, h - 0.02, -d / 2 + (i + 0.5) * d / n), (w, 0.042, d / n - 0.009), PLANK, hue(s, 0.13, base), NEAR, bevel=0.008, ao_bot=0.82)
    s.box((0, h - 0.02, 0), (w, 0.04, d), PLANK, flat(base, 1.0), FAR)
    for sx in (-1, 1):
        for sz in (-1, 1):
            timber(s, (sx * (w / 2 - 0.09), 0.0, sz * (d / 2 - 0.08)), (sx * (w / 2 - 0.09), h - 0.04, sz * (d / 2 - 0.08)), 0.072, 0.072, DARK, s.tint(0.08, 0.92), NEAR, bevel=0.26, segs=1, bend=0.0, ao_ends=0.78, cap_bevel=False)
        bevel_box(s, (sx * (w / 2 - 0.09), h - 0.09, 0), (0.042, 0.09, d - 0.16), DARK, s.tint(0.08, 0.90), NEAR, bevel=0.008)
    s.box((0, h - 0.09, -d / 2 + 0.08), (w - 0.18, 0.08, 0.036), DARK, s.tint(0.08, 0.88), NEAR)
    s.box((0, h - 0.09, d / 2 - 0.08), (w - 0.18, 0.08, 0.036), DARK, s.tint(0.08, 0.88), NEAR)
    if solid:
        s.solid((0, h - 0.04, 0), (w, 0.08, d))
    s.pop()


def wt_chair(s, x, y, z, yaw=0.0, tint=0.85):
    """Silla rústica con asiento y respaldo biselados y patas redondeadas."""
    s.push(x, y, z, yaw)
    bevel_box(s, (0, 0.45, 0), (0.42, 0.038, 0.40), PLANK, s.tint(0.1, tint), BOTH, bevel=0.009, ao_bot=0.82)
    for sx in (-1, 1):
        timber(s, (sx * 0.18, 0, -0.17), (sx * 0.18, 0.44, -0.17), 0.046, 0.046, DARK, lods=NEAR, bevel=0.30, segs=1, bend=0.0, cap_bevel=False)
        timber(s, (sx * 0.18, 0, 0.17), (sx * 0.18, 0.95, 0.23), 0.046, 0.046, DARK, lods=NEAR, bevel=0.30, segs=1, bend=0.0, cap_bevel=False)
    for h in (0.62, 0.85):
        bevel_box(s, (0, h, 0.21), (0.36, 0.09, 0.024), PLANK, s.tint(0.1, tint), NEAR, bevel=0.006)
    s.pop()


def wt_bunk(s, x, y, z, yaw=0.0, long=1.9, wide=0.85, blanket=(0.55, 0.32, 0.26), high=0.42, solid=True):
    """Catre con estructura biselada, colchón redondeado, manta de 14×12 suave y almohada suave."""
    s.push(x, y, z, yaw)
    for sx in (-1, 1):
        for sz in (-1, 1):
            hh = high * 1.2 if sz > 0 else high * 1.9
            timber(s, (sx * (wide / 2 - 0.04), 0, sz * (long / 2 - 0.04)), (sx * (wide / 2 - 0.04), hh, sz * (long / 2 - 0.04)), 0.072, 0.072, DARK, lods=NEAR, bevel=0.26, segs=1, bend=0.0, ao_ends=0.78, cap_bevel=False)
        bevel_box(s, (sx * (wide / 2 - 0.02), high - 0.06, 0), (0.042, 0.12, long - 0.1), DARK, s.tint(0.08, 0.92), NEAR, bevel=0.008)
    bevel_box(s, (0, high + 0.35, -long / 2 + 0.03), (wide - 0.1, 0.13, 0.032), PLANK, s.tint(0.10, 0.92), NEAR, bevel=0.008)
    bevel_box(s, (0, high + 0.05, 0), (wide - 0.06, 0.16, long - 0.1), CANVAS, (0.92, 0.88, 0.78), BOTH, bevel=0.045, ao_bot=0.82)

    def quilt(u, v):
        edge = max(0.0, abs(u - 0.5) * 2 - 0.84)
        wrinkle = 0.024 * noise.noise(Vector((u * 6.0, v * 8.0, x))) + 0.012 * math.sin(u * 14.0 + v * 5.0) * (0.3 + 0.7 * v)
        return (
            (u - 0.5) * wide * 1.04,
            high + 0.145 + wrinkle - 0.22 * edge * 5.0,
            (v - 0.5) * long,
        )

    def q_ao(u, v, _p):
        return 0.90 + 0.12 * math.sin(u * 14.0 + v * 5.0) * 0.5

    us = [i / 14 for i in range(15)]
    vs = [0.34 + 0.66 * k / 12 for k in range(13)]
    surf(s, quilt, us, vs, CANVAS, lambda u, v, p: _mul_c(blanket, q_ao(u, v, p)), NEAR, lambda u, v, p: (p.x * UV * 2, p.z * UV * 2), flip=True, smooth=True)
    smooth_rock(s, (0, high + 0.19, -long / 2 + 0.26), (wide * 0.72, 0.14, 0.34), CANVAS, (0.95, 0.92, 0.85), NEAR, rough=0.04, u_segs=10, v_segs=5, pillow=True)
    if solid:
        s.solid((0, (high + 0.14) / 2, 0), (wide, high + 0.14, long))
    s.pop()


def wt_chest(s, x, y, z, w=0.6, h=0.42, d=0.42, yaw=0.0, tint=None, solid=True, broken=False, mat=PLANK):
    """Cajón o baúl con tablas y refuerzos biselados. Idéntico `s.solid` que `parts_monte.chest`."""
    s.push(x, y, z, yaw)
    tint = tint or s.tint(0.14, 0.95)
    if broken:
        for sz in (-1, 1):
            s.push(0, h / 2, sz * d / 2, 0, sz * s.rng.uniform(0.0, 0.35))
            bevel_box(s, (0, 0, 0), (w, h, 0.024), mat, tint, NEAR, bevel=0.006, ao_bot=0.80)
            s.pop()
        bevel_box(s, (-w / 2, h * 0.42, 0), (0.024, h * 0.84, d), mat, tint, NEAR, bevel=0.006, ao_bot=0.80)
        bevel_box(s, (0, 0.015, 0), (w, 0.032, d), mat, tint, NEAR, bevel=0.006)
    else:
        bevel_box(s, (0, h / 2, 0), (w, h, d), mat, tint, BOTH if max(w, h) > 0.5 else NEAR, bevel=0.014, ao_bot=0.78)
        for sx in (-1, 1):
            for e in (-1, 1):
                bevel_box(s, (sx * (w / 2 - 0.05), h / 2, e * (d / 2 + 0.01)), (0.072, h + 0.012, 0.024), DARK, s.tint(0.08, 0.88), NEAR, bevel=0.006, ao_bot=0.78)
        # Listón superior de tapa biselado.
        bevel_box(s, (0, h + 0.008, 0), (w + 0.02, 0.022, d + 0.02), mat, _mul_c(tint, 0.94), NEAR, bevel=0.007)
    if solid:
        s.solid((0, h / 2, 0), (w, h, d))
    s.pop()


def wt_drum(s, x, z, y=0.0, lying=None, mat=PAINT, tint=None):
    """Tambor de 200 litros con cuerpo torneado suave de 28 lados y nervios redondeados. Idéntico `s.solid` que `s.drum`."""
    tint = tint or s.tint(0.2, 0.8)
    s.push(x, y + (0.0 if lying is None else 0.29), z, lying or 0.0)
    if lying is not None:
        s.M = s.M @ Matrix.Rotation(math.pi / 2, 4, "X") @ Matrix.Translation((0, -0.44, 0))
    # Perfil torneado continuo con rebordes y nervios redondeados.
    prof = [
        (0.01, 0.0), (0.282, 0.0), (0.296, 0.018), (0.284, 0.034),
        (0.284, 0.284), (0.299, 0.302), (0.284, 0.320),
        (0.284, 0.568), (0.299, 0.586), (0.284, 0.604),
        (0.284, 0.850), (0.296, 0.870), (0.276, 0.878), (0.01, 0.862),
    ]
    lathe(s, prof, mat, 24, tint, BOTH, smooth=True)
    # Tapones superior grande y chico.
    s.tube((0.14, 0.86, 0.08), (0.14, 0.888, 0.08), 0.034, sides=14, mat=IRON, tint=(0.45, 0.42, 0.40), lods=NEAR)
    s.tube((-0.13, 0.86, -0.07), (-0.13, 0.884, -0.07), 0.018, sides=10, mat=IRON, tint=(0.45, 0.42, 0.40), lods=NEAR)
    s.pop()
    s.solid((x, y + (0.44 if lying is None else 0.29), z), (0.52, 0.88, 0.52) if lying is None else (0.52, 0.56, 0.86), lying or 0.0)


def wt_lantern(s, x, y, z, arm=(0.0, 0.0), reach=14.0, color=0xFFB561):
    """Farol colgado con pantalla torneada suave de 24 lados y bombita suave. Idéntico `s.lamp`."""
    s.tube((x, y + 0.12, z), (x, y + 0.42, z), 0.007, sides=8, mat=IRON, lods=NEAR)
    if arm != (0.0, 0.0):
        timber(s, (x + arm[0], y + 0.42, z + arm[1]), (x, y + 0.42, z), 0.032, 0.032, IRON, lods=NEAR, bevel=0.30, segs=2, bend=0.002)
    s.push(x, y, z)
    lathe(s, [(0.175, 0.018), (0.165, 0.048), (0.115, 0.095), (0.062, 0.135), (0.045, 0.155)], IRON, 18, (0.70, 0.65, 0.60), BOTH, smooth=True)
    lathe(s, [(0.042, 0.138), (0.110, 0.090), (0.168, 0.018)], PAINT, 16, (1.05, 1.0, 0.88), NEAR, smooth=True, inside=True)
    lathe(s, [(0.005, -0.105), (0.036, -0.092), (0.056, -0.045), (0.054, 0.005), (0.032, 0.050)], "lamp_glow", 16, (1, 1, 1), BOTH, smooth=True)
    s.pop()
    s.lamp((x, y - 0.08, z), reach, color)


def smooth_rock(s, center, size, mat="rock_quarry", tint=None, lods=NEAR, rough=0.16, u_segs=10, v_segs=6, yaw=0.0, pillow=False):
    """Piedra o almohada orgánica cerrada con normales suaves continuas (sin costuras ni caras cúbicas)."""
    tint = tint or s.tint(0.16, 0.92)
    seed_r = s.rng.uniform(0, 600)
    hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
    co, si = math.cos(yaw), math.sin(yaw)

    for lod in lods:
        nu = u_segs if lod == 0 else max(6, u_segs // 2)
        nv = v_segs if lod == 0 else max(3, v_segs // 2)
        us = [i / nu for i in range(nu + 1)]
        # Evita polos exactamente degenerados manteniendo el casquete cerrado.
        vs = [0.02 + 0.96 * k / nv for k in range(nv + 1)]

        def fn(u, v):
            az = 2 * math.pi * u
            el = (v - 0.5) * math.pi
            ce, se = math.cos(el), math.sin(el)
            dx, dy, dz = math.cos(az) * ce, se, math.sin(az) * ce
            if pillow:
                # Forma acolchada/bolsa con puntas levemente pellizcadas.
                sq = 1.0 + 0.18 * (dx * dx * dz * dz)
                pinch = 1.0 - 0.18 * (dx * dx) * (1.0 - abs(dy))
                n_k = 1.0 + rough * noise.noise(Vector((dx * 1.8 + seed_r, dy * 1.8, dz * 1.8)))
                lx, ly, lz = dx * hx * sq * n_k, dy * hy * pinch * n_k, dz * hz * sq * n_k
            else:
                n_k = 1.0 + rough * (noise.noise(Vector((dx * 1.4 + seed_r, dy * 1.4, dz * 1.4))) * 1.6 + 0.45 * noise.noise(Vector((dx * 3.2 + seed_r, dy * 3.2, dz * 3.2))))
                # Base levemente chata para apoyar natural en el piso.
                fy = dy * (0.72 if dy < 0 else 1.0)
                lx, ly, lz = dx * hx * n_k, fy * hy * n_k, dz * hz * n_k
            return (center[0] + lx * co + lz * si, center[1] + ly, center[2] + lz * co - lx * si)

        def tone(u, v, _p):
            k = lerp(0.76, 1.04, v)
            return _mul_c(tint, k)

        surf(s, fn, us, vs, mat, tone, (lod,), lambda u, v, p: ((p.x + p.z * 0.5) * UV * 1.2, (p.y + p.z * 0.5) * UV * 1.2), flip=True, smooth=True)


def wt_coil(s, x, y, z, r=0.32, turns=4, thick=0.028, tint=(0.78, 0.70, 0.52)):
    """Rollo de soga suave y continuo en el piso."""
    steps = turns * 14
    pts = []
    for i in range(steps + 1):
        a = 2 * math.pi * i / 14
        t = i / steps
        q = Vector((x + math.cos(a) * r * (1 - 0.12 * math.sin(t * 9)), y + thick + t * thick * turns * 1.25, z + math.sin(a) * r * (1 - 0.1 * math.cos(t * 7))))
        pts.append(q)
    smooth_tube_path(s, pts, thick, sides=8, mat=PLANK, tint=tint, lods=NEAR, caps=True)


def wt_campfire(s, x, z, r=0.5):
    """Fogón apagado con piedras suaves cerradas, ceniza y leños suaves."""
    def ash_fn(u, v):
        a = 2 * math.pi * u
        return (x + math.cos(a) * r * 0.9 * v, 0.07 * max(0.0, (math.cos(v * math.pi) + 1) / 2) - 0.015 * v, z + math.sin(a) * r * 0.9 * v)
    surf(s, ash_fn, [i / 14 for i in range(15)], [k / 3 for k in range(4)], "gravel_ballast", (0.30, 0.29, 0.28), NEAR, lambda u, v, p: (p.x * UV, p.z * UV), smooth=True)
    for i in range(9):
        a = 2 * math.pi * i / 9 + s.rng.uniform(-0.1, 0.1)
        k = s.rng.uniform(0.24, 0.34)
        smooth_rock(s, (x + math.cos(a) * r, 0.07, z + math.sin(a) * r), (k, k * 0.72, k * 0.88), "rock_quarry", lods=NEAR, rough=0.18, u_segs=9, v_segs=5, yaw=a)
    for i in range(4):
        a = i * 1.7 + 0.4
        round_pole(s, (x + math.cos(a) * r * 0.72, 0.05, z + math.sin(a) * r * 0.72), (x - math.cos(a) * 0.07, 0.20, z - math.sin(a) * 0.07), 0.045, 0.03, mat="bark_log", tint=(0.22, 0.20, 0.19), lods=NEAR, sides=8, segs=2, bend=0.012)


def wt_stump(s, x, z, r=0.32, h=0.45, axe=True, solid=True):
    """Tocón con raíces acampanadas torneado suave de 16 lados + hacha con cabo suave."""
    s.push(x, 0, z)
    prof = [(r * 1.38, -0.05), (r * 1.18, h * 0.14), (r * 1.04, h * 0.36), (r * 1.01, h * 0.72), (r * 0.99, h * 0.95), (r * 0.94, h)]
    lathe(s, prof, "bark_log", 16, s.tint(0.12, 0.92), BOTH, smooth=True)
    lathe(s, [(0.01, h), (r * 0.94, h)], PLANK, 16, [c * 0.88 for c in CUT], BOTH, smooth=False)
    s.pop()
    if axe:
        round_pole(s, (x + 0.02, h + 0.02, z), (x + 0.42, h + 0.42, z + 0.16), 0.020, 0.025, mat=PLANK, tint=(0.95, 0.8, 0.6), lods=NEAR, sides=10, segs=3, bend=0.010)
        bevel_box(s, (x + 0.03, h + 0.05, z), (0.20, 0.13, 0.036), IRON, (0.8, 0.8, 0.85), NEAR, bevel=0.008)
    if solid:
        s.solid((x, h / 2, z), (r * 1.8, h, r * 1.8))


def wt_firewood(s, x, z, yaw, long=2.6, high=1.15, deep=0.42, y=0.0, solid=True):
    """Leña estibada con troncos de 10 lados y parantes biselados. Idéntico `s.solid` que `parts_monte.firewood`."""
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
            for e in (-1, 1):
                pts = [(q + math.cos(a) * rr, r + k * r * 1.75 + math.sin(a) * rr, e * deep / 2 + d) for a in [2 * math.pi * j / 6 + k for j in range(6)]]
                s.poly(pts, (0, 0, e), [(p[0] * 0.5, p[1] * 0.5) for p in pts], PLANK, [c * s.rng.uniform(0.65, 1.0) for c in CUT], NEAR)
            if k == rows - 1 or i in (0, cols - 1 - (k % 2)):
                s.tube((q, r + k * r * 1.75, -deep / 2 + d), (q, r + k * r * 1.75, deep / 2 + d), rr, sides=7, mat="bark_log", caps=False, lods=NEAR)
    top = rows * r * 1.75
    s.box((0, top / 2 - 0.05, 0), (long - 0.10, top - 0.12, deep - 0.08), "bark_log", (0.45, 0.42, 0.38), BOTH, step=3)
    for e in (-1, 1):
        timber(s, (e * (long / 2 + 0.05), -0.2, 0), (e * (long / 2 + 0.09), top + 0.15, 0), 0.095, 0.095, DARK, lods=BOTH, bevel=0.26, segs=3, bend=0.012, ao_ends=0.78)
    if solid:
        s.solid((0, top / 2, 0), (long + 0.1, top, deep))
    s.pop()


def wt_sandbag(s, x, y, z, yaw=0.0, k=1.0, tint=None):
    """Bolsa de arena esculpida acolchada suave (sin costuras cúbicas)."""
    t = tint or s.tint(0.18, 0.72)
    smooth_rock(s, (x, y + 0.105 * k, z), (0.58 * k, 0.23 * k, 0.37 * k), CANVAS, t, BOTH, rough=0.06, u_segs=9, v_segs=4, yaw=yaw, pillow=True)


# --- Helpers locales de detalle para la torre de vigía ----------------------------------------------------------------------
STROKES = {
    "V": [(0.0, 1.0, 0.5, 0.0), (0.5, 0.0, 1.0, 1.0)],
    "I": [(0.5, 0.0, 0.5, 1.0), (0.2, 1.0, 0.8, 1.0), (0.2, 0.0, 0.8, 0.0)],
    "G": [(0.9, 0.82, 0.72, 1.0), (0.72, 1.0, 0.22, 1.0), (0.22, 1.0, 0.05, 0.78), (0.05, 0.78, 0.05, 0.22),
          (0.05, 0.22, 0.22, 0.0), (0.22, 0.0, 0.82, 0.0), (0.82, 0.0, 0.95, 0.22), (0.95, 0.22, 0.95, 0.48), (0.52, 0.48, 0.95, 0.48)],
    "A": [(0.0, 0.0, 0.5, 1.0), (0.5, 1.0, 1.0, 0.0), (0.22, 0.36, 0.78, 0.36)],
}


def jerrycan(s, x, y, z, yaw=0.0, tint=(0.64, 0.20, 0.16), lying=False):
    """Bidón metálico tipo jerrycan de 20 L con cuerpo biselado, nervios, manija suave y tapa."""
    s.push(x, y, z, yaw)
    if lying:
        s.push(0, 0.09, 0, 0, 0, math.pi / 2)
        s.push(0, -0.23, 0)
    bevel_box(s, (0, 0.21, 0), (0.17, 0.42, 0.33), PAINT, tint, NEAR, bevel=0.022, ao_bot=0.78)
    for dz in (-0.11, 0.0, 0.11):
        bevel_box(s, (0, 0.445, dz), (0.032, 0.055, 0.026), PAINT, [c * 0.88 for c in tint], NEAR, bevel=0.005)
    s.tube((0, 0.47, -0.125), (0, 0.47, 0.125), 0.015, sides=10, mat=PAINT, tint=[c * 0.92 for c in tint], lods=NEAR)
    s.tube((0.0, 0.415, -0.11), (0.0, 0.465, -0.145), 0.024, sides=14, mat=IRON, tint=(0.45, 0.42, 0.40), lods=NEAR)
    for sx in (-1, 1):
        timber(s, (sx * 0.088, 0.08, -0.11), (sx * 0.088, 0.34, 0.11), 0.012, 0.022, PAINT, [c * 0.78 for c in tint], NEAR, bevel=0.25, segs=1, bend=0.0, cap_bevel=False)
        timber(s, (sx * 0.088, 0.08, 0.11), (sx * 0.088, 0.34, -0.11), 0.012, 0.022, PAINT, [c * 0.78 for c in tint], NEAR, bevel=0.25, segs=1, bend=0.0, cap_bevel=False)
    if lying:
        s.pop()
        s.pop()
    s.pop()


def ammo_box(s, x, y, z, yaw=0.0, tint=(0.34, 0.40, 0.26), open_lid=False):
    """Caja metálica militar de munición con cantos biselados, broche y manija."""
    s.push(x, y, z, yaw)
    bevel_box(s, (0, 0.10, 0), (0.16, 0.20, 0.32), PAINT, tint, NEAR, bevel=0.012, ao_bot=0.80)
    if open_lid:
        s.push(0, 0.20, 0.16, 0, -1.35)
        bevel_box(s, (0, 0.018, -0.16), (0.175, 0.036, 0.34), PAINT, [c * 0.9 for c in tint], NEAR, bevel=0.008)
        s.pop()
    else:
        bevel_box(s, (0, 0.205, 0), (0.175, 0.034, 0.335), PAINT, [c * 0.92 for c in tint], NEAR, bevel=0.008)
        s.tube((0, 0.232, -0.06), (0, 0.232, 0.06), 0.009, sides=8, mat=IRON, tint=(0.45, 0.44, 0.42), lods=NEAR)
    bevel_box(s, (0, 0.145, -0.168), (0.045, 0.075, 0.018), IRON, (0.52, 0.48, 0.42), NEAR, bevel=0.004)
    s.pop()


def bucket(s, x, y, z, yaw=0.0, tint=(0.66, 0.68, 0.70), rag_tint=None):
    """Balde de chapa torneado suave (24 lados) con labio enrollado, asa curva y trapo opcional."""
    s.push(x, y, z, yaw)
    prof = [(0.01, 0.005), (0.112, 0.005), (0.116, 0.016), (0.150, 0.270), (0.158, 0.280), (0.152, 0.288), (0.144, 0.280)]
    lathe(s, prof, PAINT, 20, tint, NEAR, smooth=True)
    lathe(s, [(0.144, 0.280), (0.108, 0.018), (0.01, 0.018)], IRON, 16, (0.32, 0.30, 0.28), NEAR, inside=True, smooth=True)
    arc_pts = [Vector((-math.cos(math.pi * i / 10) * 0.156, 0.27 + math.sin(math.pi * i / 10) * 0.05, math.sin(math.pi * i / 10) * 0.14)) for i in range(11)]
    smooth_tube_path(s, arc_pts, 0.006, sides=6, mat=IRON, tint=(0.45, 0.44, 0.42), lods=NEAR)
    if rag_tint:
        wt_cloth(
            s,
            lambda u, v: (0.148 + 0.052 * v, 0.282 - 0.185 * v + 0.018 * math.sin(u * 9.0) * v, (u - 0.5) * 0.15),
            9, 7, tint=rag_tint, lods=NEAR, thick=0.008,
        )
    s.pop()


def coffee_pot(s, x, y, z, yaw=0.0, tint=(0.24, 0.34, 0.44)):
    """Cafetera enlozada torneada suave (16 lados) con tapa abombada, pico y manija curva."""
    s.push(x, y, z, yaw)
    prof = [(0.01, 0.0), (0.072, 0.0), (0.054, 0.170), (0.056, 0.178), (0.022, 0.198), (0.012, 0.215), (0.004, 0.216)]
    lathe(s, prof, PAINT, 16, tint, NEAR, smooth=True)
    s.tube((0.045, 0.09, 0), (0.105, 0.165, 0), 0.014, 0.009, sides=10, mat=PAINT, tint=tint, lods=NEAR)
    smooth_tube_path(s, [(-0.055, 0.148, 0), (-0.102, 0.138, 0), (-0.108, 0.088, 0), (-0.100, 0.042, 0), (-0.066, 0.036, 0)], 0.0075, sides=6, mat=IRON, tint=(0.35, 0.34, 0.34), lods=NEAR)
    s.pop()


def bottle(s, x, y, z, h=0.26, r=0.038, tint=(0.26, 0.44, 0.22), lying=None):
    """Botella de vidrio torneada suave (14 lados) con hombro y gollete curvos."""
    s.push(x, y + (0.0 if lying is None else r), z, lying or 0.0)
    if lying is not None:
        s.push(0, 0, 0, 0, math.pi / 2)
    prof = [
        (0.005, 0.0), (r, 0.0), (r, h * 0.58),
        (r * 0.84, h * 0.68), (r * 0.42, h * 0.78),
        (r * 0.44, h * 0.98), (0.004, h),
    ]
    lathe(s, prof, "glass_dirty", 14, tint, NEAR, smooth=True)
    if lying is not None:
        s.pop()
    s.pop()


def tin_can(s, x, y, z, h=0.11, r=0.042, tint=(0.76, 0.72, 0.64), lying=None):
    """Lata de conserva torneada suave (12 lados)."""
    s.push(x, y + (0.0 if lying is None else r), z, lying or 0.0)
    if lying is not None:
        s.push(0, 0, 0, 0, math.pi / 2)
    prof = [(0.005, 0.0), (r, 0.0), (r, h), (0.005, h)]
    lathe(s, prof, PAINT, 12, tint, NEAR, smooth=True)
    if lying is not None:
        s.pop()
    s.pop()


def backpack(s, x, y, z, yaw=0.0, tint=(0.40, 0.44, 0.30)):
    """Mochila de lona redondeada con tapa, bolsillos, correas y manta arrollada suave arriba."""
    s.push(x, y, z, yaw)
    bevel_box(s, (0, 0.24, 0), (0.34, 0.46, 0.22), CANVAS, tint, NEAR, bevel=0.045, ao_bot=0.78)
    bevel_box(s, (0, 0.46, -0.02), (0.35, 0.10, 0.24), CANVAS, [c * 0.90 for c in tint], NEAR, bevel=0.028)
    for sx in (-1, 1):
        bevel_box(s, (sx * 0.195, 0.18, 0.0), (0.075, 0.24, 0.15), CANVAS, [c * 0.94 for c in tint], NEAR, bevel=0.018)
        bevel_box(s, (sx * 0.10, 0.35, -0.12), (0.028, 0.26, 0.015), DARK, (0.32, 0.26, 0.20), NEAR, bevel=0.004)
        bevel_box(s, (sx * 0.10, 0.26, 0.125), (0.04, 0.36, 0.022), CANVAS, (0.34, 0.30, 0.22), NEAR, bevel=0.005)
    round_pole(s, (-0.20, 0.54, 0.02), (0.20, 0.54, 0.02), 0.074, 0.070, mat=CANVAS, tint=(0.56, 0.36, 0.28), lods=NEAR, sides=18, segs=4, bend=0.005, rough=0.05)
    s.pop()


def boots_pair(s, x, y, z, yaw=0.0):
    """Par de borcegos gastados con puntera y caña redondeadas."""
    s.push(x, y, z, yaw)
    leather = (0.42, 0.28, 0.18)
    sole = (0.18, 0.17, 0.16)
    for sx, dyaw, dz in ((-0.09, 0.12, 0.0), (0.09, -0.18, 0.04)):
        s.push(sx, 0, dz, dyaw)
        bevel_box(s, (0, 0.018, 0.0), (0.105, 0.036, 0.28), DARK, sole, NEAR, bevel=0.009)
        bevel_box(s, (0, 0.075, -0.02), (0.10, 0.095, 0.25), DARK, leather, NEAR, bevel=0.025)
        bevel_box(s, (0, 0.18, 0.055), (0.095, 0.16, 0.115), DARK, [c * 0.90 for c in leather], NEAR, bevel=0.022)
        s.pop()
    s.pop()


def sleeping_bag(s, x, y, z, yaw=0.0, tint=(0.36, 0.44, 0.34), rolled=False):
    """Bolsa de dormir extendida (colchoneta suave con pliegues) o enrollada (20 lados)."""
    s.push(x, y, z, yaw)
    if rolled:
        round_pole(s, (-0.30, 0.13, 0), (0.30, 0.13, 0), 0.13, 0.126, mat=CANVAS, tint=tint, lods=NEAR, sides=20, segs=4, bend=0.006, rough=0.04)
        for q in (-0.18, 0.18):
            s.tube((q - 0.015, 0.13, 0), (q + 0.015, 0.13, 0), 0.137, sides=20, mat=DARK, tint=(0.24, 0.22, 0.18), caps=False, lods=NEAR)
    else:
        # Bolsa acolchada con bordes redondeados y arrugas.
        bevel_box(s, (0, 0.055, 0.05), (0.72, 0.11, 1.72), CANVAS, tint, NEAR, bevel=0.036, ao_bot=0.76)
        bevel_box(s, (0, 0.105, -0.58), (0.68, 0.042, 0.38), CANVAS, (0.78, 0.74, 0.64), NEAR, bevel=0.014)
        smooth_rock(s, (0, 0.12, -0.78), (0.46, 0.12, 0.26), CANVAS, (0.82, 0.78, 0.68), NEAR, rough=0.05, u_segs=9, v_segs=4, pillow=True)
    s.pop()


def stool(s, x, y, z, yaw=0.0, h=0.46):
    """Taburete rústico con asiento torneado biselado (24 lados) y patas redondeadas."""
    s.push(x, y, z, yaw)
    lathe(s, [(0.01, h - 0.04), (0.174, h - 0.04), (0.182, h - 0.032), (0.182, h - 0.008), (0.174, h), (0.01, h)], PLANK, 24, s.tint(0.10, 0.92), NEAR, smooth=True)
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        round_pole(s, (math.cos(a) * 0.11, h - 0.03, math.sin(a) * 0.11), (math.cos(a) * 0.17, 0, math.sin(a) * 0.17), 0.021, 0.019, mat=DARK, lods=NEAR, sides=10, segs=2, bend=0.004)
    for i in range(4):
        a0, a1 = math.pi / 4 + i * math.pi / 2, math.pi / 4 + (i + 1) * math.pi / 2
        round_pole(s, (math.cos(a0) * 0.15, h * 0.32, math.sin(a0) * 0.15), (math.cos(a1) * 0.15, h * 0.32, math.sin(a1) * 0.15), 0.014, 0.014, mat=DARK, lods=NEAR, sides=8, segs=2, bend=0.003)
    s.pop()


def field_radio(s, x, y, z, yaw=0.0, lit=False):
    """Radio de campaña con caja biselada, cuadrante suave (20 lados), perillas, micrófono y cable curvo."""
    s.push(x, y, z, yaw)
    olive = (0.38, 0.44, 0.32)
    bevel_box(s, (0, 0.14, 0), (0.44, 0.28, 0.28), PAINT, olive, NEAR, bevel=0.016, ao_bot=0.80)
    bevel_box(s, (0, 0.14, -0.145), (0.40, 0.24, 0.014), IRON, (0.28, 0.30, 0.26), NEAR, bevel=0.004)
    s.tube((-0.11, 0.175, -0.148), (-0.11, 0.175, -0.16), 0.052, sides=20, mat="lamp_glow" if lit else "glass_dirty", tint=(1.0, 0.8, 0.45) if lit else (0.9, 0.95, 0.9), lods=NEAR)
    for k in range(4):
        s.box((0.09, 0.11 + k * 0.032, -0.152), (0.14, 0.012, 0.008), DARK, (0.14, 0.14, 0.14), NEAR)
    for k in range(4):
        s.tube((-0.15 + k * 0.095, 0.06, -0.148), (-0.15 + k * 0.095, 0.06, -0.175), 0.018, sides=12, mat=DARK, tint=(0.18, 0.18, 0.18), lods=NEAR)
    s.tube((0.17, 0.28, 0.08), (0.20, 0.95, 0.12), 0.008, 0.004, sides=8, mat=IRON, tint=(0.75, 0.75, 0.78), lods=NEAR)
    bevel_box(s, (0.29, 0.025, -0.02), (0.075, 0.045, 0.11), DARK, (0.20, 0.20, 0.22), NEAR, bevel=0.009)
    smooth_cable(s, (0.17, 0.06, -0.15), (0.27, 0.03, -0.06), 0.03, 0.007, segs=8, sides=6, mat=DARK, tint=(0.15, 0.15, 0.15))
    s.pop()


def storm_lantern(s, x, y, z, lit=True):
    """Farol a kerosene torneado suave (22 lados, solo visual)."""
    s.push(x, y, z)
    red = (0.64, 0.22, 0.16)
    lathe(s, [(0.01, 0.0), (0.082, 0.0), (0.086, 0.018), (0.072, 0.055), (0.056, 0.072)], PAINT, 22, red, NEAR, smooth=True)
    lathe(s, [(0.044, 0.072), (0.052, 0.125), (0.040, 0.188)], "lamp_glow" if lit else "glass_dirty", 22, (1.0, 0.85, 0.55) if lit else (0.9, 0.9, 0.9), NEAR, smooth=True)
    lathe(s, [(0.046, 0.186), (0.070, 0.194), (0.058, 0.215), (0.026, 0.242), (0.005, 0.244)], PAINT, 22, red, NEAR, smooth=True)
    for sx in (-1, 1):
        smooth_tube_path(s, [(sx * 0.068, 0.055, 0), (sx * 0.078, 0.13, 0), (sx * 0.062, 0.205, 0)], 0.006, sides=6, mat=IRON, lods=NEAR)
    s.pop()


def portable_generator(s, x, y, z, yaw=0.0):
    """Generador portátil en jaula tubular suave (12 lados), alternador de 24 lados, tanque biselado y ruedas torneadas."""
    s.push(x, y, z, yaw)
    yel = (0.76, 0.56, 0.18)
    blk = (0.20, 0.20, 0.22)
    w, h, d = 0.50, 0.66, 0.28
    # Jaula tubular continua suave en cada lateral y travesaños.
    for sz in (-1, 1):
        loop = [(-w, 0.08, sz * d), (-w, h, sz * d), (w, h, sz * d), (w, 0.08, sz * d), (-w, 0.08, sz * d)]
        smooth_tube_path(s, loop, 0.020, sides=10, mat=IRON, tint=(0.35, 0.34, 0.32), lods=BOTH)
    for yy in (0.08, h):
        for sx in (-1, 1):
            s.tube((sx * w, yy, -d), (sx * w, yy, d), 0.020, sides=10, mat=IRON, tint=(0.35, 0.34, 0.32), lods=NEAR)
    bevel_box(s, (-0.14, 0.30, 0), (0.44, 0.34, 0.38), IRON, (0.42, 0.40, 0.38), BOTH, bevel=0.022, ao_bot=0.78)
    s.tube((0.08, 0.29, 0), (0.42, 0.29, 0), 0.16, sides=20, mat=PAINT, tint=yel, lods=BOTH)
    bevel_box(s, (0.0, 0.56, 0), (0.76, 0.17, 0.44), PAINT, yel, BOTH, bevel=0.026, ao_bot=0.84)
    s.tube((0.20, 0.645, 0.08), (0.20, 0.688, 0.08), 0.036, sides=12, mat=IRON, tint=blk, lods=NEAR)
    bevel_box(s, (-0.38, 0.44, 0.14), (0.22, 0.16, 0.14), IRON, (0.52, 0.38, 0.30), NEAR, bevel=0.014)
    s.tube((-0.44, 0.46, 0.18), (-0.56, 0.50, 0.24), 0.024, sides=10, mat=IRON, tint=(0.45, 0.35, 0.28), lods=NEAR)
    bevel_box(s, (0.46, 0.42, -0.02), (0.04, 0.28, 0.38), IRON, (0.25, 0.25, 0.27), NEAR, bevel=0.008)
    for dz in (-0.09, 0.05):
        s.tube((0.48, 0.47, dz), (0.496, 0.47, dz), 0.032, sides=12, mat="glass_dirty", tint=(0.95, 0.95, 0.9), lods=NEAR)
    for dz in (-0.10, -0.02, 0.06):
        s.box((0.485, 0.35, dz), (0.02, 0.045, 0.045), PAINT, (0.75, 0.22, 0.18), NEAR)
    for sz in (-1, 1):
        s.push(-0.38, 0.13, sz * 0.355, 0, math.pi / 2, 0)
        lathe(s, [(0.055, -0.035), (0.115, -0.038), (0.132, -0.022), (0.132, 0.022), (0.115, 0.038), (0.055, 0.035)], DARK, 20, blk, NEAR, smooth=True)
        lathe(s, [(0.008, 0.036), (0.056, 0.036), (0.056, -0.036), (0.008, -0.036)], PAINT, 14, yel, NEAR, smooth=False)
        s.pop()
        bevel_box(s, (0.36, 0.04, sz * 0.24), (0.07, 0.08, 0.07), DARK, blk, NEAR, bevel=0.009)
    s.solid((0, 0.38, 0), (1.06, 0.76, 0.68))
    s.pop()


def tool_shovel(s, x, y, z, yaw=0.0, lean=0.18):
    """Pala apoyada con cabo suave y hoja biselada."""
    s.push(x, y, z, yaw, lean)
    round_pole(s, (0, 0.24, 0), (0, 1.24, 0), 0.019, 0.018, mat=PLANK, tint=(0.86, 0.76, 0.58), lods=NEAR, sides=10, segs=3, bend=0.006)
    s.tube((-0.06, 1.28, 0), (0.06, 1.28, 0), 0.014, sides=10, mat=DARK, tint=(0.4, 0.36, 0.32), lods=NEAR)
    for sx in (-0.055, 0.055):
        s.tube((sx, 1.19, 0), (sx, 1.28, 0), 0.010, sides=8, mat=IRON, lods=NEAR)
    bevel_box(s, (0, 0.12, 0), (0.21, 0.24, 0.016), IRON, (0.58, 0.54, 0.50), NEAR, bevel=0.005)
    s.pop()


def tool_pickaxe(s, x, y, z, yaw=0.0, lean=0.22):
    """Pico apoyado con cabo suave y cabeza biselada."""
    s.push(x, y, z, yaw, lean)
    round_pole(s, (0, 0.0, 0), (0, 0.92, 0), 0.021, 0.026, mat=PLANK, tint=(0.84, 0.72, 0.54), lods=NEAR, sides=10, segs=3, bend=0.007)
    timber(s, (-0.28, 0.85, 0), (0.0, 0.90, 0), 0.042, 0.048, IRON, (0.46, 0.44, 0.42), NEAR, bevel=0.28, segs=2, taper=-0.35, bend=0.004)
    timber(s, (0.0, 0.90, 0), (0.26, 0.84, 0), 0.055, 0.028, IRON, (0.46, 0.44, 0.42), NEAR, bevel=0.28, segs=2, taper=-0.35, bend=0.004)
    s.pop()


def tool_hammer(s, x, y, z, yaw=0.0, tilt=0.0):
    """Maza / martillo con cabo redondo y cabeza biselada."""
    s.push(x, y, z, yaw, tilt)
    round_pole(s, (0, 0.0, 0), (0, 0.52, 0), 0.017, 0.017, mat=PLANK, tint=(0.88, 0.76, 0.56), lods=NEAR, sides=10, segs=2, bend=0.004)
    bevel_box(s, (0, 0.50, 0), (0.17, 0.068, 0.062), IRON, (0.42, 0.40, 0.38), NEAR, bevel=0.010)
    s.pop()


def book_row(s, x, y, z, yaw=0.0, count=7):
    """Hilera de libros con lomos biselados."""
    s.push(x, y, z, yaw)
    palette = [(0.56, 0.22, 0.18), (0.22, 0.32, 0.46), (0.68, 0.58, 0.32), (0.26, 0.40, 0.28), (0.48, 0.34, 0.24), (0.76, 0.72, 0.60)]
    cx = 0.0
    for i in range(count):
        th = s.rng.uniform(0.024, 0.042)
        hi = s.rng.uniform(0.18, 0.26)
        dp = s.rng.uniform(0.14, 0.19)
        lean = 0.22 if i == count - 1 else s.rng.uniform(-0.04, 0.04)
        s.push(cx + th / 2 + (0.04 if i == count - 1 else 0.0), hi / 2, 0, 0, 0, lean)
        bevel_box(s, (0, 0, 0), (th, hi, dp), "plaster_damp", palette[i % len(palette)], NEAR, bevel=0.005)
        s.pop()
        cx += th + 0.005
    s.pop()


def rustic_sign(s, x, z, yaw=0.0, text="VIGIA"):
    """Cartel rústico de madera con poste orgánico, tablas biseladas y letras en relieve."""
    s.push(x, 0, z, yaw)
    timber(s, (0.0, -0.15, 0.0), (0.04, 1.82, -0.03), 0.115, 0.115, DARK, s.tint(0.08, 0.92), BOTH, bevel=0.28, segs=3, bend=0.012, ao_ends=0.76)
    timber(s, (0.02, 0.45, 0.0), (0.46, 0.0, 0.05), 0.072, 0.072, DARK, lods=NEAR, bevel=0.26, segs=2, bend=0.006, ao_ends=0.78)
    smooth_rock(s, (-0.12, 0.08, 0.05), (0.28, 0.18, 0.24), "rock_quarry", lods=NEAR, rough=0.18, u_segs=9, v_segs=5)
    s.push(0.02, 1.44, -0.07, 0, 0, -0.04)
    for dy in (-0.12, 0.12):
        bevel_box(s, (0.0, dy, 0.0), (1.18, 0.22, 0.036), DARK, (0.58, 0.50, 0.40), BOTH, bevel=0.009)
    timber(s, (-0.58, 0.20, 0.0), (-0.82, 0.0, 0.0), 0.036, 0.10, DARK, (0.55, 0.48, 0.38), BOTH, bevel=0.24, segs=1, bend=0.0)
    timber(s, (-0.58, -0.20, 0.0), (-0.82, 0.0, 0.0), 0.036, 0.10, DARK, (0.55, 0.48, 0.38), BOTH, bevel=0.24, segs=1, bend=0.0)
    for sx in (-0.42, 0.42):
        bevel_box(s, (sx, 0.0, 0.024), (0.04, 0.44, 0.015), IRON, (0.5, 0.46, 0.42), NEAR, bevel=0.004)
    high, wide, pitch = 0.24, 0.14, 0.19
    x0 = -pitch * (len(text) - 1) / 2 - wide / 2
    for i, ch in enumerate(text):
        for ax, ay, bx, by in STROKES.get(ch, ()):
            p0 = Vector((-(x0 + i * pitch + ax * wide), (ay - 0.5) * high, -0.026))
            p1 = Vector((-(x0 + i * pitch + bx * wide), (by - 0.5) * high, -0.026))
            s.beam(p0, p1, 0.030, 0.016, "plaster_damp", (0.98, 0.93, 0.76), NEAR)
    s.pop()
    s.pop()


def grass_tuft(s, x, z, scale=1.0, dry=0.5):
    """Mata de pasto seco / maleza de hojas arqueadas y caídas (sin puntas rígidas triangulares)."""
    n = 5
    base_tint = (lerp(0.24, 0.44, dry), lerp(0.32, 0.40, dry), lerp(0.14, 0.20, dry))
    for i in range(n):
        a = 2 * math.pi * i / n + s.rng.uniform(-0.38, 0.38)
        h = scale * s.rng.uniform(0.22, 0.44)
        w = scale * s.rng.uniform(0.022, 0.036)
        reach = scale * s.rng.uniform(0.18, 0.38)
        ca, sa = math.cos(a), math.sin(a)
        px, pz = -sa * w, ca * w
        pts_l, pts_r = [], []
        for wf, hf, rf in ((1.0, 0.0, 0.03), (0.62, 0.72, 0.40), (0.05, 0.84, 1.0)):
            cx = x + ca * (0.03 + reach * rf)
            cz = z + sa * (0.03 + reach * rf)
            cy = -0.02 + h * hf
            pts_l.append(Vector((cx - px * wf, cy, cz - pz * wf)))
            pts_r.append(Vector((cx + px * wf, cy, cz + pz * wf)))
        t_col = tuple(c * s.rng.uniform(0.84, 1.14) for c in base_tint)
        for k in range(2):
            p0, p1, p2, p3 = pts_l[k], pts_r[k], pts_r[k + 1], pts_l[k + 1]
            nrm = (p1 - p0).cross(p2 - p0)
            if nrm.length < 1e-8:
                continue
            nrm.normalize()
            v0, v1 = k * 0.20, (k + 1) * 0.20
            ao0, ao1 = lerp(0.68, 1.05, k / 2), lerp(0.68, 1.05, (k + 1) / 2)
            uv4 = [(0.02, v0), (0.10, v0), (0.09, v1), (0.03, v1)]
            emit_poly(s, [p0, p1, p2, p3], nrm, uv4, CANVAS, [_mul_c(t_col, ao0), _mul_c(t_col, ao0), _mul_c(t_col, ao1), _mul_c(t_col, ao1)], NEAR)
            emit_poly(s, [p0 - nrm * 0.002, p1 - nrm * 0.002, p2 - nrm * 0.002, p3 - nrm * 0.002], -nrm, uv4, CANVAS, [_mul_c(t_col, ao0 * 0.85), _mul_c(t_col, ao0 * 0.85), _mul_c(t_col, ao1 * 0.85), _mul_c(t_col, ao1 * 0.85)], NEAR)


def _shutter_leaf(s, cx, h, out_sign, tint):
    """Hoja de postigo hecha de 3 tablas verticales biseladas + 2 travesaños + flejes de hierro."""
    for k in range(3):
        bx = cx + (k - 1) * 0.148
        bevel_box(s, (bx, h / 2, 0), (0.140, h - 0.04, 0.028), PLANK, _mul_c(tint, s.rng.uniform(0.92, 1.06)), NEAR, bevel=0.006, ao_bot=0.82)
    for yy in (0.18, h - 0.18):
        s.box((cx, yy, out_sign * 0.020), (0.42, 0.055, 0.016), IRON, (0.45, 0.42, 0.40), NEAR)


def window_dressing(s, a, b, y0, y1, out_dir, shutter_left=False, shutter_right=False, curtain=False, board=False):
    """Alféizar biselado, dintel/goterón biselado, postigos de tablas, cortina con pliegues suaves y tabla clavada."""
    a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
    d = b - a
    L = d.length
    du = d / L
    out = Vector((out_dir[0], 0, out_dir[1])).normalized()
    mid = (a + b) / 2
    yaw = math.atan2(-du.z, du.x)
    # Alféizar saliente con bisel y goterón/dintel superior biselado.
    s.push(mid.x, y0 - 0.028, mid.z, yaw)
    bevel_box(s, (0, 0, 0), (L + 0.24, 0.062, 0.20), DARK, s.tint(0.08, 0.86), NEAR, bevel=0.012, ao_bot=0.76)
    bevel_box(s, (0, y1 - y0 + 0.070, 0), (L + 0.28, 0.072, 0.18), DARK, s.tint(0.08, 0.82), NEAR, bevel=0.013, ao_bot=0.74)
    s.pop()
    h = y1 - y0
    out_sign = 1.0 if out.dot(Vector((du.z, 0, -du.x))) > 0 else -1.0
    if shutter_left:
        p = a + out * 0.085
        s.push(p.x, y0, p.z, yaw + out_sign * 0.22, roll=0.04)
        _shutter_leaf(s, -0.24, h, out_sign, s.tint(0.10, 0.78))
        s.pop()
    if shutter_right:
        p = b + out * 0.085
        s.push(p.x, y0, p.z, yaw - out_sign * 0.22, roll=-0.06)
        _shutter_leaf(s, 0.24, h, out_sign, s.tint(0.10, 0.76))
        s.pop()
    if board:
        p0 = a + du * (L * 0.08) + out * 0.075 + Vector((0, y0 + h * 0.22, 0))
        p1 = a + du * (L * 0.92) + out * 0.075 + Vector((0, y0 + h * 0.64, 0))
        timber(s, p0, p1, 0.030, 0.155, PLANK, (0.92, 0.84, 0.68), NEAR, bevel=0.20, segs=3, bend=0.008)
    if curtain:
        inside = -out * 0.07
        s.tube(a + inside + Vector((0, y1 - 0.02, 0)), b + inside + Vector((0, y1 - 0.02, 0)), 0.011, sides=10, mat=IRON, lods=NEAR)
        wt_cloth(
            s,
            lambda u, v: (
                a + du * (L * (0.04 + 0.35 * u + 0.02 * math.sin(v * 3.0) * v))
                + inside * (1.0 + 0.48 * math.sin(u * 20.0 + v * 1.2) * (0.25 + 0.75 * v) + 0.16 * math.cos(u * 9.0) * v)
                + Vector((0, lerp(y1 - 0.03, y0 + 0.04, v) - 0.045 * math.sin(u * 7.0) * v, 0))
            ),
            14, 8,
            tint=(0.64, 0.60, 0.48),
            lods=NEAR,
            thick=0.009,
            fold_ao=lambda u, v, _p: (0.88 + 0.14 * (0.5 + 0.5 * math.sin(u * 20.0 + v * 1.2))) * lerp(0.88, 1.0, min(1.0, v / 0.25)),
        )


# --- Torre: patas, anillos y cruces -----------------------------------------------------------------------------------------
s.chunk("c00")
for sx in (-1, 1):
    for sz in (-1, 1):
        cuts = (-0.3, LEVEL, LEVEL * 2, LEVEL * 3, FLOOR - 0.22)
        for y0, y1 in zip(cuts, cuts[1:]):
            timber(
                s,
                (sx * half(y0), y0, sz * half(y0)),
                (sx * half(y1), y1, sz * half(y1)),
                0.275, 0.275, DARK, s.tint(0.08, 1.0), BOTH,
                bevel=0.22, segs=3, bend=0.013, twist=0.024, ao_ends=0.74,
            )
            m = (max(y0, 0) + y1) / 2
            s.solid((sx * half(m), m, sz * half(m)), (0.34, y1 - max(y0, 0), 0.34))
        bevel_box(s, (sx * FOOT, 0.14, sz * FOOT), (0.66, 0.46, 0.66), "concrete_mossy", s.tint(0.08, 0.96), BOTH, bevel=0.036, ao_bot=0.72, ao_top=0.96)
        s.solid((sx * FOOT, 0.18, sz * FOOT), (0.66, 0.36, 0.66))
for face in range(4):
    s.push(yaw=face * math.pi / 2)
    for k in range(1, 5):
        y = LEVEL * k - (0.30 if k < 4 else 0.24)
        h = half(y)
        timber(
            s, (-h - 0.3, y, -h - 0.02), (h + 0.3, y, -h - 0.02),
            0.135, 0.225, DARK, s.tint(0.08, 0.95), BOTH,
            bevel=0.22, segs=3, bend=0.014, twist=0.020, ao_ends=0.78,
        )
    for lo, hi in ((0.35, LEVEL * 2 - 0.45), (LEVEL * 2 - 0.15, FLOOR - 0.45)):
        a, b = half(lo), half(hi)
        for e in (-1, 1):
            q = 0.16 * e - 0.02
            timber(
                s, (-e * a, lo, -a + q), (e * b, hi, -b + q),
                0.075, 0.175, DARK, s.tint(0.08, 0.9), BOTH,
                bevel=0.22, segs=3, bend=0.016, twist=0.022, ao_ends=0.78,
            )
            if lo > 1:
                continue
            for i in range(4):
                y = lo + 0.24 + i * 0.44
                t = (y - lo) / (hi - lo)
                s.solid((lerp(-e * a, e * b, t), y, lerp(-a, -b, t) + q), (0.62, 0.46, 0.12))
        # Perno pasante central con arandelas en cada cruz.
        mz = -(a + b) / 2
        my = (lo + hi) / 2 + 0.03
        s.tube((0, my, mz - 0.24), (0, my, mz + 0.24), 0.044, sides=14, mat=IRON, lods=NEAR)
        for dz in (-0.21, 0.21):
            s.tube((0, my, mz + dz - 0.018), (0, my, mz + dz + 0.018), 0.068, sides=14, mat=IRON, tint=(0.50, 0.46, 0.42), lods=NEAR)
    s.pop()

with s.aside(155801):
    # Zapatas escalonadas biseladas con placas metálicas, escuadras y pernos suaves en las 4 patas.
    for sx in (-1, 1):
        for sz in (-1, 1):
            fx, fz = sx * FOOT, sz * FOOT
            bevel_box(s, (fx, 0.07, fz), (0.86, 0.16, 0.86), "concrete_mossy", s.tint(0.08, 0.86), NEAR, bevel=0.026, ao_bot=0.72)
            bevel_box(s, (fx, 0.385, fz), (0.72, 0.055, 0.72), "concrete_worn", s.tint(0.06, 0.92), NEAR, bevel=0.016)
            bevel_box(s, (fx, 0.422, fz), (0.48, 0.028, 0.48), IRON, (0.46, 0.42, 0.38), NEAR, bevel=0.007)
            for ox in (-0.18, 0.18):
                for oz in (-0.18, 0.18):
                    s.tube((fx + ox, 0.43, fz + oz), (fx + ox, 0.485, fz + oz), 0.022, sides=8, mat=IRON, tint=(0.56, 0.50, 0.44), lods=NEAR)
            for side in (-1, 1):
                s.box((fx + side * 0.15, 0.58, fz), (0.026, 0.32, 0.16), IRON, (0.48, 0.44, 0.40), NEAR)
                s.box((fx, 0.58, fz + side * 0.15), (0.16, 0.32, 0.026), IRON, (0.48, 0.44, 0.40), NEAR)
            for by in (0.51, 0.66):
                s.tube((fx - 0.185, by, fz), (fx + 0.185, by, fz), 0.018, sides=8, mat=IRON, tint=(0.62, 0.56, 0.50), lods=NEAR)
                s.tube((fx, by, fz - 0.185), (fx, by, fz + 0.185), 0.018, sides=8, mat=IRON, tint=(0.62, 0.56, 0.50), lods=NEAR)
    # Flejes metálicos biselados con bulones suaves en cada nivel de anillo y patas.
    for k in range(1, 5):
        y = LEVEL * k - (0.30 if k < 4 else 0.24)
        h = half(y)
        for sx in (-1, 1):
            for sz in (-1, 1):
                px, pz = sx * h, sz * h
                bevel_box(s, (px, y, pz), (0.33, 0.12, 0.33), IRON, (0.44, 0.40, 0.38), NEAR, bevel=0.012, ao_bot=0.82)
                for dy in (-0.032, 0.032):
                    s.tube((px - 0.185, y + dy, pz), (px + 0.185, y + dy, pz), 0.014, sides=8, mat=IRON, tint=(0.60, 0.55, 0.50), lods=NEAR)
                    s.tube((px, y + dy, pz - 0.185), (px, y + dy, pz + 0.185), 0.014, sides=8, mat=IRON, tint=(0.60, 0.55, 0.50), lods=NEAR)
    # Cruces reparadas con tablas empalmadas biseladas y chapas remachadas.
    for face, lo, hi, e, kind in ((0, 0.35, LEVEL * 2 - 0.45, 1, "board"), (1, LEVEL * 2 - 0.15, FLOOR - 0.45, -1, "tin"), (2, 0.35, LEVEL * 2 - 0.45, -1, "board")):
        s.push(yaw=face * math.pi / 2)
        a, b = half(lo), half(hi)
        q = 0.16 * e - 0.02
        p0 = Vector((-e * a, lo, -a + q))
        p1 = Vector((e * b, hi, -b + q))
        pa, pb = p0.lerp(p1, 0.26), p0.lerp(p1, 0.60)
        if kind == "board":
            timber(s, pa + Vector((0, 0, -0.055)), pb + Vector((0, 0, -0.055)), 0.042, 0.19, PLANK, (0.95, 0.86, 0.68), NEAR, bevel=0.22, segs=3, bend=0.008)
            for t in (0.31, 0.43, 0.55):
                pm = p0.lerp(p1, t)
                bevel_box(s, (pm.x, pm.y, pm.z - 0.015), (0.06, 0.21, 0.16), IRON, (0.48, 0.42, 0.38), NEAR, bevel=0.008)
        else:
            timber(s, pa, pb, 0.12, 0.21, "corrugated_grey", (0.72, 0.70, 0.66), NEAR, bevel=0.18, segs=3, bend=0.006)
            for t in (0.30, 0.56):
                pm = p0.lerp(p1, t)
                s.tube((pm.x, pm.y, pm.z - 0.10), (pm.x, pm.y, pm.z + 0.10), 0.016, sides=10, mat=IRON, lods=NEAR)
        s.pop()
    # Escalera metálica de mantenimiento con largueros y peldaños de 12 lados suaves.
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
        s.tube((xx - 0.20, yy, zz), (xx + 0.20, yy, zz), 0.013, sides=8, mat=IRON, tint=(0.54, 0.50, 0.46), lods=NEAR)
    for k in range(1, 5):
        yy = LEVEL * k - (0.30 if k < 4 else 0.24)
        t = (yy - ly0) / (ly1 - ly0)
        xx = lerp(lx0, lx1, t)
        for dx in (-0.20, 0.20):
            s.beam((xx + dx, yy, -half(yy) - 0.18), (xx + dx, yy, -half(yy) - 0.02), 0.03, 0.04, IRON, lods=NEAR)
    # Cañería eléctrica suave (10 lados) con caja de paso y tablero biselados.
    p_bot = Vector((FOOT + 0.16, 0.25, -FOOT - 0.04))
    p_top = Vector((HEAD + 0.16, FLOOR - 0.22, -HEAD - 0.04))
    s.tube(p_bot, p_top, 0.024, sides=10, mat=IRON, tint=(0.36, 0.38, 0.40), lods=BOTH)
    for i in range(8):
        pm = p_bot.lerp(p_top, (i + 0.5) / 8)
        s.box((pm.x - 0.02, pm.y, pm.z + 0.01), (0.09, 0.035, 0.07), IRON, (0.50, 0.46, 0.42), NEAR)
    pm_box = p_bot.lerp(p_top, 0.115)
    bevel_box(s, (pm_box.x + 0.04, pm_box.y, pm_box.z), (0.14, 0.26, 0.20), PAINT, (0.52, 0.54, 0.50), NEAR, bevel=0.012)
    smooth_tube_path(s, [p_top, (2.34, FLOOR - 0.20, -2.46), (2.22, FLOOR - 0.18, -2.46), (2.22, FLOOR + 1.48, -2.46)], 0.022, sides=8, mat=IRON, tint=(0.36, 0.38, 0.40), lods=NEAR)
    bevel_box(s, (2.22, FLOOR + 1.56, -2.47), (0.24, 0.32, 0.12), PAINT, (0.48, 0.50, 0.46), NEAR, bevel=0.012)
    smooth_cable(s, (pm_box.x, pm_box.y + 0.10, pm_box.z), (1.1, 2.47, -3.45), 0.28, 0.010, segs=10, sides=6, mat=DARK, tint=(0.16, 0.16, 0.18))
    smooth_cable(s, (2.10, FLOOR + 1.60, -2.47), (-2.38, FLOOR + 2.25, -2.47), 0.14, 0.010, segs=10, sides=6, mat=DARK, tint=(0.16, 0.16, 0.18))
    smooth_cable(s, (-2.42, FLOOR + 0.55, -2.42), (-3.02, FLOOR + 0.95, -3.02), 0.12, 0.011, segs=8, sides=6, mat=DARK, tint=(0.16, 0.16, 0.18))
    # Tensores de acero con catenaria continua suave, tensores roscados y bloques biselados.
    ty = LEVEL * 3 - 0.30
    th = half(ty)
    for top_p, anc_p in (
        ((th, ty, -th), (6.75, 0.16, -4.55)),
        ((-th, ty, -th), (-7.15, 0.16, -1.55)),
        ((-th, ty, th), (-6.25, 0.16, 5.55)),
        ((th, ty, th), (6.85, 0.16, 2.15)),
    ):
        a, b = Vector(top_p), Vector(anc_p)
        smooth_cable(s, a, b, 0.08, 0.011, segs=8, sides=6, mat=IRON, tint=(0.42, 0.42, 0.44), lods=BOTH)
        t0, t1 = b.lerp(a, 0.06), b.lerp(a, 0.14)
        s.tube(t0, t1, 0.026, sides=12, mat=IRON, tint=(0.56, 0.52, 0.48), lods=NEAR)
        bevel_box(s, (anc_p[0], 0.10, anc_p[2]), (0.34, 0.24, 0.34), "concrete_mossy", s.tint(0.08, 0.85), NEAR, bevel=0.024, ao_bot=0.72)
        s.tube((anc_p[0], -0.10, anc_p[2]), b + (b - a).normalized() * 0.25, 0.024, sides=10, mat=IRON, tint=(0.48, 0.44, 0.40), lods=NEAR)

# --- Escalera: cuatro tramos ida y vuelta, con descansos ------------------------------------------------------------------------
s.chunk("c01")
LANE = (0.575, 1.725)
for k in range(4):
    left = k % 2 == 0
    s_yaw = math.pi / 2 if left else -math.pi / 2
    x0 = 1.05 if left else -1.05
    wt_stairs(s, x0, LEVEL * k, LANE[k % 2], s_yaw, N, RISE, RUN, 1.06, rails=(1, 1))
    if k == 3:
        break
    y = LEVEL * (k + 1)
    a, b = (-2.12, -1.05) if left else (1.05, 2.12)
    wt_deck(s, a, b, 0.0, 2.28, y, along="z", solid=0.2)
    for z in (0.02, 2.26):
        timber(s, (a, y - 0.12, z), (b, y - 0.12, z), 0.085, 0.145, DARK, lods=NEAR, bevel=0.22, segs=2, bend=0.005, ao_ends=0.80)
    for x in (a + 0.05, b - 0.05):
        timber(s, (x, y - 0.22, -half(y)), (x, y - 0.22, half(y)), 0.095, 0.165, DARK, lods=BOTH, bevel=0.22, segs=4, bend=0.010, ao_ends=0.78)
    out = a if left else b
    wt_rail(s, [(out, 0.02), (out, 2.28)], y)
    inner = b if left else a
    wt_rail(s, [(out, 0.02), (inner, 0.02)], y, gap=2)
    wt_rail(s, [(out, 2.28), (inner, 2.28)], y, gap=2)

# --- Piso de arriba: cabina y balcón, con la trampa de la escalera y dos pedazos caídos --------------------------------------------
s.chunk("c02")
WIDE = 3.62
HATCH = (-1.52, 1.05, 1.12, 2.30)
GAP = (2.46, WIDE, -1.35, 0.35)
CORNER = (-WIDE, -1.1, 2.46, WIDE)
SIDE = (-WIDE, -2.46, 0.9, 2.46)
wt_deck(s, -WIDE, WIDE, -WIDE, WIDE, FLOOR, along="x", holes=(HATCH, GAP, CORNER, SIDE), solid=0.2, base=0.92, jagged_holes=(1, 2, 3))
for i in range(9):
    x = -WIDE + 0.12 + (2 * WIDE - 0.24) * i / 8
    z1 = 2.4 if x < -1.1 else WIDE
    if -1.6 < x < 1.1:
        for a, b in ((-WIDE, 1.08), (2.34, z1)):
            timber(s, (x, FLOOR - 0.14, a), (x, FLOOR - 0.14, b), 0.095, 0.175, DARK, lods=BOTH, bevel=0.22, segs=4, bend=0.010, ao_ends=0.80)
    else:
        timber(s, (x, FLOOR - 0.14, -WIDE), (x, FLOOR - 0.14, z1 if x > -2.5 else 0.9), 0.095, 0.175, DARK, lods=BOTH, bevel=0.22, segs=4, bend=0.011, ao_ends=0.80)
# El tablón que quedó cruzado sobre el agujero (biselado con ligera curvatura) y las puntas rotas.
timber(s, (2.94, FLOOR - 0.005, -1.75), (2.98, FLOOR + 0.0, 0.75), 0.40, 0.052, PLANK, (1.0, 0.92, 0.78), BOTH, bevel=0.18, segs=4, bend=0.009, twist=0.015, ao_ends=0.86)
s.solid((2.96, FLOOR - 0.03, -0.5), (0.40, 0.10, 2.5))
timber(s, (-3.3, FLOOR - 0.1, 0.9), (-3.15, FLOOR - 1.2, 1.35), 0.20, 0.052, PLANK, s.tint(0.12, 0.90), NEAR, bevel=0.20, segs=3, bend=0.018, taper=-0.18)
timber(s, (-1.2, FLOOR - 0.05, 2.9), (-1.7, FLOOR - 0.9, 3.0), 0.20, 0.052, PLANK, s.tint(0.12, 0.88), NEAR, bevel=0.20, segs=3, bend=0.016, taper=-0.20)
for face in range(4):
    s.push(yaw=face * math.pi / 2)
    for x in (-HEAD, HEAD):
        timber(s, (x, FLOOR - 1.35, -half(FLOOR - 1.35)), (x, FLOOR - 0.24, -WIDE + 0.12), 0.115, 0.135, DARK, s.tint(0.08, 0.92), BOTH, bevel=0.22, segs=3, bend=0.008, ao_ends=0.76)
    s.pop()
# Baranda del balcón: sigue el borde y se corta en los agujeros.
E = WIDE - 0.06
wt_rail(s, [(-E, 0.85), (-E, -E), (E, -E), (E, -1.4)], FLOOR, mids=2)
wt_rail(s, [(E, 0.4), (E, E), (-1.05, E)], FLOOR, mids=2)
timber(s, (E, FLOOR + 0.95, -1.4), (E - 0.15, FLOOR + 0.1, -0.6), 0.072, 0.072, DARK, lods=NEAR, bevel=0.28, segs=3, bend=0.014, taper=-0.15)
wt_rail(s, [(1.0, 1.08), (-1.56, 1.08), (-1.56, 2.30)], FLOOR, high=0.95)

with s.aside(155802):
    # Barroteado biselado en la baranda del balcón + empalme y lona de camuflaje de alta resolución (20×12).
    for x in (-3.25, -2.75, -1.95, -1.45, -0.55, 0.15, 0.95, 2.15, 3.05):
        if abs(x - (-1.45)) < 0.05:
            timber(s, (x, FLOOR + 0.04, -E), (x + 0.08, FLOOR + 0.62, -E - 0.18), 0.036, 0.036, PLANK, s.tint(0.12, 0.88), NEAR, bevel=0.28, segs=1, bend=0.004, cap_bevel=False)
        else:
            timber(s, (x, FLOOR + 0.04, -E), (x, FLOOR + 0.96, -E), 0.035, 0.035, PLANK, s.tint(0.12, 0.84), NEAR, bevel=0.28, segs=1, bend=0.0, ao_ends=0.80, cap_bevel=False)
    for z in (-3.05, -2.45, -1.75, -0.85, -0.15, 0.45):
        timber(s, (-E, FLOOR + 0.04, z), (-E, FLOOR + 0.96, z), 0.035, 0.035, PLANK, s.tint(0.12, 0.84), NEAR, bevel=0.28, segs=1, bend=0.0, ao_ends=0.80, cap_bevel=False)
    timber(s, (E - 0.03, FLOOR + 0.92, -1.95), (E - 0.03, FLOOR + 0.96, -1.22), 0.032, 0.10, PLANK, (0.94, 0.86, 0.70), NEAR, bevel=0.22, segs=1, bend=0.003, cap_bevel=False)
    wt_cloth(
        s,
        lambda u, v: (
            lerp(-2.35, -0.85, u),
            FLOOR + 1.03 - 0.78 * v + 0.042 * math.sin(u * 10.0) * v + 0.014 * math.cos(u * 21.0 + v * 3.0) * v,
            -E - 0.055 - 0.11 * math.sin(v * 3.1) - 0.045 * math.cos(u * 11.0) * v - 0.018 * math.sin(u * 23.0) * v * v,
        ),
        16, 10,
        tint=(0.42, 0.46, 0.32),
        lods=BOTH,
        thick=0.012,
        fold_ao=lambda u, v, _p: 0.88 + 0.14 * (0.5 + 0.5 * math.cos(u * 11.0)),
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
    wt_coil(s, -3.02, FLOOR, -0.25, 0.26, 3, thick=0.022)
    timber(s, (-E + 0.04, FLOOR + 0.88, -0.72), (-E + 0.04, FLOOR + 0.88, -0.38), 0.045, 0.045, DARK, lods=NEAR, bevel=0.30, segs=2, bend=0.003)

# --- Cabina: paredes de tablas biseladas, carpintería y techo acanalado sinusoidal -----------------------------------------
s.chunk("c03")
C, TOP = 2.4, FLOOR + 2.55
RIDGE = TOP + 1.15
front = [(0.5, FLOOR + 1.0, 2.7, FLOOR + 2.0), (3.35, FLOOR, 4.35, FLOOR + 2.1)]
wide = [(0.6, FLOOR + 1.0, 2.2, FLOOR + 2.0), (2.6, FLOOR + 1.0, 4.2, FLOOR + 2.0)]
wt_plank_wall(s, (-C, -C), (C, -C), FLOOR, TOP, front, base=OXIDE)
wt_plank_wall(s, (-C, C), (C, C), FLOOR, TOP, [(1.2, FLOOR + 1.1, 3.6, FLOOR + 2.0)], base=OXIDE, missing=0.03)
gable = lambda x: TOP + 1.08 * (1 - abs(x - C) / C)
wt_plank_wall(s, (-C, -C), (-C, C), FLOOR, TOP, wide, top=gable, base=OXIDE)
wt_plank_wall(s, (C, -C), (C, C), FLOOR, TOP, wide, top=gable, base=OXIDE)
wt_window(s, (-C + 0.5, -C), (-C + 2.7, -C), FLOOR + 1.0, FLOOR + 2.0, cols=4, broken=0.5)
wt_window(s, (-C + 1.2, C), (-C + 3.6, C), FLOOR + 1.1, FLOOR + 2.0, cols=4, broken=0.6)
for x in (-C, C):
    for a, b in ((0.6, 2.2), (2.6, 4.2)):
        wt_window(s, (x, -C + a), (x, -C + b), FLOOR + 1.0, FLOOR + 2.0, cols=3, broken=0.55)
wt_plank_door(s, (-C + 3.38, -C - 0.02), 0.94, 2.04, 1.95 + math.pi / 2 - 0.25, y=FLOOR, solid=True)
for sx in (-1, 1):
    for sz in (-1, 1):
        timber(s, (sx * C, FLOOR, sz * C), (sx * C, FLOOR + 2.48, sz * C), 0.165, 0.165, DARK, s.tint(0.08, 0.92), BOTH, bevel=0.22, segs=3, bend=0.006, ao_ends=0.76)

# Techo a dos aguas: cabriadas y correas biseladas + chapa sinusoidal real + cumbrera curva.
OVER = 3.80
fall = (RIDGE - TOP) / C
for i in range(7):
    x = -3.4 + 6.8 * i / 6
    for e in (-1, 1):
        timber(s, (x, RIDGE - 0.02, 0), (x, RIDGE - fall * OVER - 0.02, e * OVER), 0.075, 0.135, DARK, s.tint(0.08, 0.92), BOTH if i in (0, 3, 6) else NEAR, bevel=0.22, segs=4, bend=0.009, ao_ends=0.80)
for e in (-1, 1):
    for t in (0.12, 0.45, 0.78, 0.98):
        timber(s, (-3.55, RIDGE + 0.07 - fall * OVER * t, e * OVER * t), (3.55, RIDGE + 0.07 - fall * OVER * t, e * OVER * t), 0.062, 0.062, DARK, s.tint(0.08, 0.90), NEAR, bevel=0.24, segs=4, bend=0.008, ao_ends=0.84)
    wt_tin_roof(s, (-3.6, RIDGE + 0.12, 0), (7.2, 0, 0), (0, -fall * OVER, e * OVER), rust=0.7, length=2.2, skip=((6, 1),) if e > 0 else ((1, 1),))
wt_ridge_cap(s, -3.65, 3.65, RIDGE + 0.19, half_z=0.24, drop=0.105, sections=4)
# Choque del techo: idéntico al original.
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
    # Umbral, bisagras, aldaba y candado biselados.
    bevel_box(s, (-C + 3.85, FLOOR + 0.015, -C), (1.02, 0.032, 0.16), IRON, (0.48, 0.44, 0.40), NEAR, bevel=0.006)
    s.push(-C + 3.38, FLOOR, -C - 0.02, 1.95 + math.pi / 2 - 0.25)
    for hy in (0.32, 1.68):
        s.box((0.20, hy, -0.022), (0.38, 0.055, 0.016), IRON, (0.40, 0.36, 0.34), NEAR)
        s.tube((0.01, hy - 0.045, -0.026), (0.01, hy + 0.045, -0.026), 0.014, sides=8, mat=IRON, lods=NEAR)
    s.box((0.84, 1.02, -0.024), (0.14, 0.045, 0.018), IRON, (0.44, 0.40, 0.36), NEAR)
    s.box((0.88, 0.96, -0.038), (0.045, 0.062, 0.024), IRON, (0.58, 0.50, 0.34), NEAR)
    s.box((0.84, 1.00, 0.032), (0.03, 0.14, 0.045), IRON, (0.46, 0.42, 0.38), NEAR)
    s.pop()
    # Chapas parcheadas sinusoidales levemente deformadas + tirante de peso biselado.
    for px, e, sx_len, z0_t, z1_t in ((0.25, -1, 1.15, 0.22, 0.62), (-1.95, 1, 1.25, 0.35, 0.78)):
        p0 = Vector((px, RIDGE + 0.21 - fall * OVER * z0_t, e * OVER * z0_t))
        down = Vector((0.04, -fall * OVER * (z1_t - z0_t), e * OVER * (z1_t - z0_t)))
        wt_corrugated_sheet(s, p0, (sx_len, 0, 0.03), down, "corrugated_grey", (0.76, 0.74, 0.70), NEAR, curl=0.045, warp=0.016, rows=2, rim=True, screws=True, force_up=True)
        timber(s, p0 + Vector((-0.05, 0.045, 0)) + down * 0.5, p0 + Vector((sx_len + 0.05, 0.045, 0.03)) + down * 0.5, 0.065, 0.045, PLANK, (0.86, 0.78, 0.62), NEAR, bevel=0.22, segs=2, bend=0.006)
    # Canaleta media caña curva suave en el alero frontal (-Z) + soportes + bajada pluvial continua de 14 lados.
    gy = RIDGE - fall * OVER - 0.02
    gz = -OVER - 0.05
    g_prof = [(-0.060, 0.036), (-0.052, -0.014), (-0.024, -0.040), (0.0, -0.046), (0.024, -0.040), (0.052, -0.014), (0.060, 0.036)]
    surf(s, lambda u, v_i: (lerp(-3.58, 3.58, u), gy + g_prof[int(v_i)][1], gz + g_prof[int(v_i)][0]),
         [i / 6 for i in range(7)], list(range(len(g_prof))), IRON, (0.50, 0.48, 0.46), NEAR,
         lambda u, v_i, p: (p.x * UV, v_i * 0.04), flip=False, smooth=True)
    surf(s, lambda u, v_i: (lerp(-3.58, 3.58, u), gy + g_prof[int(v_i)][1] + 0.006, gz + g_prof[int(v_i)][0] * 0.92),
         [0.0, 1.0], list(range(len(g_prof))), IRON, (0.38, 0.36, 0.35), NEAR,
         lambda u, v_i, p: (p.x * UV, v_i * 0.04), flip=True, smooth=True)
    s.box((0.0, gy - 0.02, gz), (7.15, 0.05, 0.11), IRON, (0.50, 0.48, 0.46), FAR, step=4)
    for i in range(9):
        gx = -3.4 + 6.8 * i / 8
        s.box((gx, gy + 0.01, gz + 0.04), (0.024, 0.09, 0.14), IRON, (0.42, 0.40, 0.38), NEAR)
    downspout = [
        (-3.52, gy - 0.03, gz),
        (-3.55, gy - 0.18, gz - 0.04),
        (-3.56, FLOOR - 0.18, -3.66),
        (-3.40, FLOOR - 0.28, -3.48),
        (-2.72, FLOOR - 0.65, -2.72),
        (-2.62, FLOOR - 0.80, -2.62),
        (-3.16, 0.48, -3.16),
        (-3.22, 0.38, -3.22),
        (-3.34, 0.29, -3.34),
    ]
    smooth_tube_path(s, downspout, 0.040, sides=14, mat=IRON, tint=(0.48, 0.46, 0.44), lods=NEAR, caps=True)
    # Pararrayos suave en el hastial oeste (-X).
    s.tube((-2.35, RIDGE + 0.05, 0.0), (-2.35, RIDGE + 1.48, 0.0), 0.022, 0.008, sides=12, mat=IRON, tint=(0.56, 0.46, 0.36), lods=BOTH)
    for a in (0.0, 2.1, 4.2):
        s.tube((-2.35, RIDGE + 1.25, 0.0), (-2.35 + math.cos(a) * 0.16, RIDGE + 1.46, math.sin(a) * 0.16), 0.008, 0.003, sides=8, mat=IRON, tint=(0.58, 0.48, 0.36), lods=NEAR)
    smooth_cable(s, (-2.35, RIDGE + 0.18, 0.0), (-2.55, FLOOR + 0.15, 0.08), 0.06, 0.009, segs=10, sides=6, mat=IRON, tint=(0.45, 0.42, 0.38))

# --- Adentro -----------------------------------------------------------------------------------------------------------------------
s.chunk("c04")
wt_bunk(s, -1.88, FLOOR, -1.35, long=1.85, wide=0.8, blanket=(0.38, 0.44, 0.34))
wt_table(s, -0.35, FLOOR, -1.98, w=1.7, d=0.62)
wt_chair(s, -0.2, FLOOR, -1.25, 0.5)
# Radio grande de la cabina con caja biselada y cuadrantes/perillas de 18 lados.
s.push(-0.75, FLOOR + 0.78, -2.02, math.pi - 0.15)
bevel_box(s, (0, 0.17, 0), (0.56, 0.34, 0.32), PAINT, (0.44, 0.50, 0.38), NEAR, bevel=0.018, ao_bot=0.80)
for q in (-0.17, 0.02):
    s.tube((q, 0.22, -0.16), (q, 0.22, -0.185), 0.055, sides=18, mat="glass_dirty", lods=NEAR)
for q in (-0.2, -0.1, 0.0, 0.1, 0.2):
    s.tube((q, 0.08, -0.16), (q, 0.08, -0.19), 0.022, sides=12, mat=DARK, lods=NEAR)
s.pop()
s.box((0.12, FLOOR + 0.79, -1.95), (0.42, 0.012, 0.30), CANVAS, (1.0, 0.98, 0.9), NEAR)
tin_can(s, 0.38, FLOOR + 0.78, -1.86, 0.10, 0.04, (0.8, 0.8, 0.75))
# Estufita de tambor torneada suave (28 lados) con rebordes, puerta biselada y caño suave de 20 lados.
s.push(0.86, FLOOR, 0.62)
stove_prof = [
    (0.01, 0.135), (0.196, 0.135), (0.208, 0.154), (0.198, 0.172),
    (0.198, 0.420), (0.208, 0.438), (0.198, 0.456),
    (0.198, 0.695), (0.208, 0.716), (0.192, 0.722), (0.01, 0.722),
]
lathe(s, stove_prof, IRON, 24, (0.62, 0.52, 0.48), BOTH, smooth=True)
bevel_box(s, (0, 0.012, 0), (0.7, 0.022, 0.7), IRON, (0.55, 0.5, 0.48), NEAR, bevel=0.007)
for a in (0.5, 2.6, 4.7):
    timber(s, (math.cos(a) * 0.17, 0, math.sin(a) * 0.17), (math.cos(a) * 0.15, 0.18, math.sin(a) * 0.15), 0.036, 0.036, IRON, lods=NEAR, bevel=0.28, segs=2, bend=0.003)
bevel_box(s, (0, 0.36, -0.198), (0.20, 0.18, 0.032), IRON, (0.4, 0.36, 0.34), NEAR, bevel=0.007)
s.tube((0, 0.72, 0), (0, 3.55, 0), 0.062, sides=20, mat=IRON, tint=(0.7, 0.6, 0.55), caps=False)
# Collarín del caño en el techo y sombrerete cónico suave.
s.tube((0, 0.72, 0), (0, 0.78, 0), 0.075, sides=20, mat=IRON, tint=(0.48, 0.44, 0.42), lods=NEAR)
lathe(s, [(0.135, 3.55), (0.085, 3.62), (0.018, 3.685), (0.004, 3.69)], IRON, 22, (0.56, 0.52, 0.48), NEAR, smooth=True)
s.solid((0, 0.4, 0), (0.42, 0.8, 0.42))
s.pop()
for i in range(7):
    round_pole(s, (-2.30, FLOOR + 0.5, 0.42 + i * 0.045), (-2.30, FLOOR + 0.78 + 0.01 * (i % 2), 0.42 + i * 0.045), 0.010, 0.009, mat=DARK, lods=NEAR, sides=8, segs=2, bend=0.002)
bevel_box(s, (-0.02, FLOOR + 2.22, -2.35), (1.1, 0.26, 0.018), PLANK, (1.0, 0.9, 0.7), NEAR, bevel=0.005)
s.box((-2.33, FLOOR + 1.45, 0.0), (0.015, 0.75, 0.50), CANVAS, (1.0, 0.96, 0.82), NEAR)
s.box((-2.318, FLOOR + 1.52, -0.05), (0.012, 0.16, 0.14), PAINT, (0.75, 0.20, 0.14), NEAR)
bevel_box(s, (-2.2, FLOOR + 2.08, 1.5), (0.26, 0.032, 1.2), PLANK, s.tint(0.10, 0.92), NEAR, bevel=0.007)
for i in range(5):
    tin_can(s, -2.2, FLOOR + 2.095, 1.05 + i * 0.2, 0.125, 0.05, s.tint(0.3, 0.75))
# Tacho interior torneado suave (24 lados).
s.push(0.62, FLOOR, -2.1)
lathe(s, [(0.01, 0.0), (0.148, 0.0), (0.154, 0.014), (0.150, 0.405), (0.158, 0.418), (0.148, 0.422), (0.01, 0.422)], PAINT, 24, (0.5, 0.55, 0.42), NEAR, smooth=True)
s.pop()
wt_lantern(s, 0.2, FLOOR + 1.86, -0.4, reach=15.0)

with s.aside(155804):
    bevel_box(s, (-2.23, FLOOR + 2.12, -1.00), (0.24, 0.030, 1.38), PLANK, s.tint(0.10, 0.90), NEAR, bevel=0.007)
    for dz in (-1.52, -0.48):
        timber(s, (-2.35, FLOOR + 1.98, dz), (-2.13, FLOOR + 2.11, dz), 0.028, 0.032, DARK, lods=NEAR, bevel=0.24, segs=1, bend=0.0, cap_bevel=False)
    book_row(s, -2.23, FLOOR + 2.135, -1.52, math.pi / 2, count=7)
    bottle(s, -2.22, FLOOR + 2.135, -0.82, 0.25, 0.036, (0.28, 0.46, 0.24))
    tin_can(s, -2.22, FLOOR + 2.135, -0.68, 0.12, 0.044, (0.76, 0.66, 0.52))
    ammo_box(s, -2.22, FLOOR + 2.135, -0.48, 0.04, tint=(0.46, 0.32, 0.24))
    for sy in (FLOOR + 1.46, FLOOR + 1.84):
        bevel_box(s, (-1.82, sy, 2.24), (0.94, 0.030, 0.24), PLANK, s.tint(0.10, 0.90), NEAR, bevel=0.007)
        for dx in (-0.34, 0.34):
            timber(s, (-1.82 + dx, sy - 0.16, 2.35), (-1.82 + dx, sy - 0.01, 2.14), 0.028, 0.032, DARK, lods=NEAR, bevel=0.24, segs=1, bend=0.0, cap_bevel=False)
    book_row(s, -2.14, FLOOR + 1.855, 2.24, 0.0, count=6)
    tin_can(s, -1.56, FLOOR + 1.855, 2.24, 0.11, 0.042, (0.72, 0.68, 0.56))
    bottle(s, -1.96, FLOOR + 1.475, 2.24, 0.24, 0.035, (0.44, 0.28, 0.16))
    tin_can(s, -1.78, FLOOR + 1.475, 2.24, 0.11, 0.040, (0.64, 0.28, 0.22))
    for dz in (1.05, 1.95):
        timber(s, (-2.35, FLOOR + 1.96, dz), (-2.10, FLOOR + 2.07, dz), 0.028, 0.032, DARK, lods=NEAR, bevel=0.24, segs=1, bend=0.0, cap_bevel=False)
    bottle(s, -2.20, FLOOR + 2.095, 2.02, 0.26, 0.038, (0.48, 0.30, 0.16))
    s.tube((-0.56, FLOOR + 1.12, -1.94), (-0.52, FLOOR + 1.88, -1.88), 0.007, 0.003, sides=8, mat=IRON, tint=(0.76, 0.76, 0.78), lods=NEAR)
    bevel_box(s, (-0.42, FLOOR + 0.805, -1.86), (0.065, 0.04, 0.105), DARK, (0.20, 0.20, 0.22), NEAR, bevel=0.008)
    smooth_cable(s, (-0.52, FLOOR + 0.84, -1.88), (-0.42, FLOOR + 0.81, -1.86), 0.025, 0.006, segs=8, sides=6, mat=DARK, tint=(0.15, 0.15, 0.15))
    s.box((-0.18, FLOOR + 0.795, -1.90), (0.16, 0.014, 0.22), CANVAS, (0.96, 0.94, 0.86), NEAR)
    s.box((-0.02, FLOOR + 0.795, -1.90), (0.16, 0.014, 0.22), CANVAS, (0.94, 0.91, 0.82), NEAR)
    for k, dz in enumerate((-2.16, -2.09)):
        s.tube((0.02, FLOOR + 0.805, dz), (0.42, FLOOR + 0.805, dz + 0.02 * k), 0.024, sides=14, mat=CANVAS, tint=(0.92, 0.88, 0.74), lods=NEAR)
    coffee_pot(s, -0.05, FLOOR + 0.78, -2.12, 0.6, tint=(0.24, 0.36, 0.46))
    bevel_box(s, (-0.82, FLOOR + 0.12, -2.02), (0.28, 0.24, 0.19), DARK, (0.20, 0.20, 0.22), NEAR, bevel=0.014, ao_bot=0.78)
    for dx, col in ((-0.08, (0.72, 0.18, 0.14)), (0.08, (0.16, 0.16, 0.18))):
        s.tube((-0.82 + dx, FLOOR + 0.24, -2.02), (-0.82 + dx, FLOOR + 0.275, -2.02), 0.014, sides=10, mat=IRON, tint=col, lods=NEAR)
        smooth_cable(s, (-0.82 + dx, FLOOR + 0.27, -2.02), (-0.75 + dx * 0.5, FLOOR + 0.78, -2.02), 0.08, 0.008, segs=10, sides=6, mat=DARK, tint=col)
    s.box((-2.32, FLOOR + 1.18, 0.42), (0.012, 0.28, 0.22), CANVAS, (0.94, 0.90, 0.78), NEAR)
    for dy, dz in ((1.62, -0.10), (1.42, 0.12), (1.28, -0.14)):
        s.tube((-2.33, FLOOR + dy, dz), (-2.305, FLOOR + dy, dz), 0.014, sides=10, mat=PAINT, tint=(0.78, 0.18, 0.14), lods=NEAR)
    bevel_box(s, (2.30, FLOOR + 1.48, -2.06), (0.13, 0.34, 0.28), "plaster_damp", (0.92, 0.92, 0.88), NEAR, bevel=0.012)
    s.box((2.23, FLOOR + 1.48, -2.06), (0.012, 0.16, 0.045), PAINT, (0.78, 0.16, 0.14), NEAR)
    s.box((2.23, FLOOR + 1.48, -2.06), (0.012, 0.045, 0.16), PAINT, (0.78, 0.16, 0.14), NEAR)
    bevel_box(s, (1.72, FLOOR + 1.72, 2.33), (0.76, 0.10, 0.032), DARK, lods=NEAR, bevel=0.007)
    for px in (1.46, 1.64, 1.82, 2.00):
        s.tube((px, FLOOR + 1.72, 2.32), (px, FLOOR + 1.74, 2.24), 0.014, sides=10, mat=DARK, lods=NEAR)
    wt_cloth(
        s,
        lambda u, v: (
            1.64 + (u - 0.5) * (0.28 + 0.17 * v),
            FLOOR + 1.72 - 0.88 * v,
            2.26 - 0.075 * math.sin(u * 13.0) * v - 0.045 * v,
        ),
        12, 9, tint=(0.44, 0.46, 0.34), lods=NEAR, thick=0.010,
        fold_ao=lambda u, v, _p: 0.88 + 0.14 * (0.5 + 0.5 * math.sin(u * 13.0)),
    )
    wt_cloth(
        s,
        lambda u, v: (
            1.96 + (u - 0.5) * 0.15,
            FLOOR + 1.72 - 0.62 * v,
            2.25 - 0.038 * math.sin(u * 11.0) * v,
        ),
        10, 8, tint=(0.56, 0.30, 0.24), lods=NEAR, thick=0.009,
    )
    sleeping_bag(s, -1.88, FLOOR + 0.57, -0.78, math.pi / 2 + 0.12, tint=(0.54, 0.36, 0.26), rolled=True)
    wt_chest(s, -1.86, FLOOR, -1.35, 0.64, 0.32, 0.42, 0.08, tint=(0.62, 0.56, 0.44), solid=False)
    backpack(s, -2.06, FLOOR, -0.26, 1.35)
    boots_pair(s, -1.28, FLOOR, -1.08, 0.65)
    wt_chest(s, 1.98, FLOOR, 2.02, 0.62, 0.42, 0.44, -0.18, solid=False)
    tin_can(s, 1.94, FLOOR + 0.42, 1.98, 0.11, 0.04, (0.72, 0.68, 0.58))
    coffee_pot(s, 0.74, FLOOR + 0.72, 0.53, -0.6, tint=(0.62, 0.24, 0.20))
    bucket(s, 0.48, FLOOR, 0.78, 0.3, tint=(0.48, 0.46, 0.44))
    s.tube((0.64, FLOOR, 0.44), (0.72, FLOOR + 0.76, 0.52), 0.009, sides=8, mat=IRON, tint=(0.35, 0.34, 0.34), lods=NEAR)
    for k in range(4):
        round_pole(s, (0.92 + k * 0.08, FLOOR + 0.045, 0.96), (0.94 + k * 0.08, FLOOR + 0.045, 1.32), 0.042, 0.039, mat="bark_log", lods=NEAR, sides=10, segs=2, bend=0.006, end_mat=PLANK, end_tint=CUT)

# --- Reflector en la esquina, pluma con roldana acanalada y mástil --------------------------------------------------------
s.push(-3.02, FLOOR, -3.02, math.pi / 4)
s.tube((0, 0, 0), (0, 1.0, 0), 0.07, sides=20, mat=IRON)
lathe(s, [(0.23, 0.0), (0.22, 0.035), (0.14, 0.06), (0.08, 0.08)], IRON, 24, (0.56, 0.52, 0.48), NEAR, smooth=True)
for e in (-1, 1):
    timber(s, (e * 0.36, 0.98, 0), (e * 0.36, 1.42, 0), 0.05, 0.034, IRON, lods=BOTH, bevel=0.25, segs=2, bend=0.0)
timber(s, (-0.38, 1.0, 0), (0.38, 1.0, 0), 0.052, 0.052, IRON, lods=BOTH, bevel=0.25, segs=2, bend=0.0)
s.push(0, 1.42, 0, 0, -math.pi / 2 - 0.30)
lathe(s, [(0.01, -0.305), (0.12, -0.285), (0.22, -0.235), (0.30, -0.14), (0.345, -0.02), (0.365, 0.14), (0.36, 0.168), (0.33, 0.168)], PAINT, 24, (0.52, 0.56, 0.44), BOTH, smooth=True)
lathe(s, [(0.33, 0.13), (0.01, 0.10)], "lamp_glow", 22, (1, 1, 1), BOTH, smooth=False)
lathe(s, [(0.368, 0.11), (0.376, 0.14), (0.376, 0.192), (0.33, 0.192), (0.325, 0.155)], IRON, 24, (0.8, 0.75, 0.7), NEAR, smooth=True)
s.pop()
s.lamp((0, 1.35, -0.55), 24.0, 0xFFE2A8)
s.solid((0, 0.85, 0), (0.6, 1.7, 0.6))
s.pop()
# Pluma biselada + roldana con garganta + sogas con caída suave.
timber(s, (-1.9, TOP + 0.15, -0.55), (-4.9, TOP - 0.05, -0.55), 0.135, 0.165, DARK, s.tint(0.08, 0.94), BOTH, bevel=0.22, segs=4, bend=0.010, ao_ends=0.78)
timber(s, (-2.45, FLOOR + 1.1, -0.55), (-4.1, TOP - 0.05, -0.55), 0.095, 0.105, DARK, s.tint(0.08, 0.92), BOTH, bevel=0.22, segs=3, bend=0.008, ao_ends=0.78)
# Polea torneada de 26 lados con garganta para la soga.
s.push(-4.72, TOP - 0.28, -0.55, 0, math.pi / 2, 0)
lathe(s, [(0.03, -0.06), (0.155, -0.06), (0.155, -0.036), (0.125, -0.016), (0.125, 0.016), (0.155, 0.036), (0.155, 0.06), (0.03, 0.06)], IRON, 26, (0.52, 0.48, 0.46), BOTH, smooth=True)
s.pop()
smooth_cable(s, (-4.60, TOP - 0.28, -0.55), (-4.58, 1.0, -0.55), sag=0.0, r=0.016, segs=12, sides=8, mat=PLANK, tint=(0.8, 0.7, 0.5), lods=BOTH, sway=0.05)
smooth_cable(s, (-4.86, TOP - 0.28, -0.55), (-3.42, FLOOR + 0.9, -0.55), sag=0.14, r=0.016, segs=10, sides=8, mat=PLANK, tint=(0.8, 0.7, 0.5), lods=BOTH)
# Mástil de radio suave (16 lados) + tensores suaves + bandera de 24×12.
s.tube((2.6, RIDGE - 0.3, 0), (2.6, RIDGE + 3.4, 0), 0.05, 0.03, sides=16, mat=IRON)
for y, w in ((2.6, 0.75), (2.9, 0.6), (3.2, 0.45)):
    s.tube((2.6 - w, RIDGE + y, 0), (2.6 + w, RIDGE + y, 0), 0.016, sides=10, mat=IRON, lods=BOTH)
for p in ((-3.3, RIDGE + 0.15, 0), (3.2, RIDGE - 1.9, 3.5), (3.2, RIDGE - 1.9, -3.5)):
    smooth_cable(s, (2.6, RIDGE + 2.3, 0), p, 0.08, 0.010, segs=10, sides=6, mat=IRON, tint=(0.45, 0.44, 0.44), lods=BOTH)


def flag(u, v):
    w = (0.11 * math.sin(u * 8.0 + v * 1.4) + 0.03 * math.sin(u * 17.0 - v * 2.0)) * u
    return (2.6 + u * 1.15, RIDGE + 2.2 - v * 0.62 - 0.28 * u * u + 0.02 * math.cos(u * 12.0) * u, w)


wt_cloth(
    s, flag, 16, 8,
    tint=(0.62, 0.20, 0.15),
    lods=BOTH,
    keep=lambda u, v: not (u > 0.55 and abs(v - 0.5) < 0.12 + (u - 0.55) * 0.5),
    thick=0.010,
    fold_ao=lambda u, v, _p: 0.88 + 0.14 * (0.5 + 0.5 * math.sin(u * 8.0 + v * 1.4)),
)

with s.aside(155805):
    s.push(-3.02, FLOOR, -3.02, math.pi / 4)
    s.push(0, 1.42, 0, 0, -math.pi / 2 - 0.30)
    for ang in (0.0, math.pi / 2):
        ca, sa = math.cos(ang), math.sin(ang)
        s.tube((-ca * 0.34, 0.195, -sa * 0.34), (ca * 0.34, 0.195, sa * 0.34), 0.011, sides=8, mat=IRON, tint=(0.40, 0.38, 0.36), lods=NEAR)
    smooth_tube_path(s, [(-0.12, -0.28, 0.0), (-0.12, -0.37, 0.0), (0.12, -0.37, 0.0), (0.12, -0.28, 0.0)], 0.013, sides=8, mat=IRON, tint=(0.42, 0.40, 0.38), lods=NEAR)
    s.pop()
    s.pop()
    # Horquilla de hierro biselada, eje suave y gancho curvo forjado.
    for dz in (-0.09, 0.09):
        bevel_box(s, (-4.72, TOP - 0.16, -0.55 + dz), (0.12, 0.28, 0.022), IRON, (0.44, 0.40, 0.38), NEAR, bevel=0.005)
    s.tube((-4.72, TOP - 0.28, -0.66), (-4.72, TOP - 0.28, -0.44), 0.026, sides=14, mat=IRON, tint=(0.6, 0.56, 0.52), lods=NEAR)
    bevel_box(s, (-4.10, TOP - 0.06, -0.55), (0.24, 0.22, 0.18), IRON, (0.46, 0.42, 0.40), NEAR, bevel=0.012)
    hook_pts = [
        (-4.58, 1.02, -0.55), (-4.58, 0.87, -0.55), (-4.53, 0.80, -0.55),
        (-4.50, 0.73, -0.55), (-4.55, 0.67, -0.55), (-4.62, 0.68, -0.55), (-4.66, 0.75, -0.55),
    ]
    smooth_tube_path(s, hook_pts, 0.014, sides=10, mat=IRON, tint=(0.52, 0.46, 0.42), lods=NEAR, caps=True)
    smooth_cable(s, (-3.42, FLOOR + 0.90, -0.55), (-3.06, FLOOR + 0.10, -0.30), 0.10, 0.015, segs=10, sides=8, mat=PLANK, tint=(0.80, 0.70, 0.50))
    # Veleta y anemómetro con copas semiesféricas suaves (14 lados).
    vy = RIDGE + 1.48
    s.tube((2.08, vy, 0.0), (3.14, vy, 0.0), 0.012, sides=10, mat=IRON, tint=(0.56, 0.52, 0.48), lods=BOTH)
    bevel_box(s, (3.04, vy + 0.02, 0.0), (0.24, 0.14, 0.016), PAINT, (0.72, 0.24, 0.18), BOTH, bevel=0.004)
    s.tube((2.16, vy + 0.06, 0.0), (2.00, vy, 0.0), 0.011, 0.004, sides=8, mat=IRON, lods=NEAR)
    s.tube((2.16, vy - 0.06, 0.0), (2.00, vy, 0.0), 0.011, 0.004, sides=8, mat=IRON, lods=NEAR)
    for a in (0.4, 2.5, 4.6):
        ex, ez = 2.6 + math.cos(a) * 0.24, math.sin(a) * 0.24
        s.tube((2.6, vy + 0.32, 0.0), (ex, vy + 0.32, ez), 0.010, sides=8, mat=IRON, lods=NEAR)
        s.push(ex, vy + 0.32, ez, a)
        lathe(s, [(0.044, -0.045), (0.042, 0.0), (0.032, 0.035), (0.012, 0.048)], PAINT, 14, (0.76, 0.74, 0.68), NEAR, smooth=True)
        s.pop()
    smooth_cable(s, (2.6, RIDGE + 2.55, 0.03), (2.42, TOP + 0.42, 0.15), 0.16, 0.010, segs=10, sides=6, mat=DARK, tint=(0.18, 0.18, 0.20))

# --- Abajo: carpa rota (28×18 suave), fogón, leña, letrina y la carga que se soltó -----------------------------------------
s.chunk("c05")
s.push(-5.6, 0, -3.6, 0.55)


def tent(side):
    def fn(u, v):
        z = -1.5 + 3.0 * u
        top = 1.85 - (0.95 * max(0.0, u - 0.45) ** 1.3 * 2) - 0.07 * math.sin(u * math.pi)
        # Curva suave en la cumbrera (v cerca de 0) para apoyar sobre el palo sin quiebre filoso.
        ridge_drop = 0.035 * (1.0 - math.exp(-v * 18.0))
        x = side * (1.35 * v + 0.09 * math.sin(v * math.pi) * -1)
        sag = -0.125 * math.sin(v * math.pi) * (0.6 + 0.6 * u)
        folds = 0.024 * math.sin(u * 18.0 + v * 4.0) * math.sin(v * math.pi) + 0.012 * math.cos(v * 14.0 - u * 7.0) * v
        n_val = 0.028 * noise.noise(Vector((u * 5.0, v * 4.0, side * 3.0)))
        y = lerp(top + 0.03, 0.02, v) - ridge_drop + sag + folds + n_val
        return (x, y, z)
    return fn


def tent_ao(u, v, _p):
    crease = 0.5 + 0.5 * math.sin(u * 18.0 + v * 4.0)
    bottom = lerp(0.84, 1.0, min(1.0, (1.0 - v) / 0.22))
    return (0.90 + 0.12 * crease) * bottom


OLIVE = (0.50, 0.53, 0.38)
wt_cloth(s, tent(-1), 22, 14, tint=OLIVE, lods=BOTH, thick=0.014, fold_ao=tent_ao)
wt_cloth(s, tent(1), 22, 14, tint=[c * 0.94 for c in OLIVE], lods=BOTH,
         keep=lambda u, v: not (0.30 < u < 0.52 + 0.15 * v and 0.25 < v < 0.85), thick=0.014, fold_ao=tent_ao)
round_pole(s, (0, 0, -1.48), (0, 1.9, -1.48), 0.034, 0.030, mat=DARK, lods=BOTH, sides=12, segs=4, bend=0.012, ao_ends=0.78)
round_pole(s, (0, 0, 1.40), (0.35, 0.95, 1.30), 0.034, 0.030, mat=DARK, lods=NEAR, sides=10, segs=3, bend=0.012, ao_ends=0.78)
round_pole(s, (0, 1.86, -1.55), (0, 1.80, 0.1), 0.028, 0.026, mat=DARK, lods=NEAR, sides=10, segs=4, bend=0.010, ao_ends=0.82)
for e in (-1, 1):
    smooth_cable(s, (0, 1.85, -1.5), (e * 0.7, 0.02, -2.6), 0.05, 0.010, segs=10, sides=8, mat=PLANK, tint=(0.8, 0.7, 0.5))
# Choque de la carpa: idéntico al original.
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
bevel_box(s, (0, 0.015, -0.1), (2.2, 0.032, 2.9), CANVAS, (0.42, 0.40, 0.32), BOTH, bevel=0.010)
s.spot((0, 0.03, -0.55), 0.0, 0)
with s.aside(155806):
    for e in (-1, 1):
        round_pole(s, (e * 0.72, -0.05, -2.62), (e * 0.68, 0.22, -2.55), 0.018, 0.015, mat=DARK, lods=NEAR, sides=8, segs=2, bend=0.004)
        for gz in (-1.05, 0.15, 1.15):
            smooth_cable(s, (e * 1.32, 0.12, gz), (e * 1.72, 0.02, gz), 0.022, 0.008, segs=6, sides=6, mat=PLANK, tint=(0.80, 0.72, 0.54))
            round_pole(s, (e * 1.75, -0.04, gz), (e * 1.68, 0.20, gz), 0.016, 0.013, mat=DARK, lods=NEAR, sides=8, segs=2, bend=0.003)
    sleeping_bag(s, -0.34, 0.03, 0.42, 0.06, tint=(0.36, 0.44, 0.34))
    sleeping_bag(s, 0.28, 0.03, 0.26, math.pi / 2 - 0.12, tint=(0.54, 0.32, 0.24), rolled=True)
    backpack(s, -1.42, 0.0, -1.18, 0.85, tint=(0.44, 0.40, 0.30))
    boots_pair(s, -1.36, 0.0, -0.68, 1.15)
    storm_lantern(s, -1.12, 0.0, -1.52, lit=False)
s.pop()

wt_campfire(s, -2.6, -6.2)
round_pole(s, (-3.35, 0, -6.2), (-3.1, 1.15, -6.2), 0.028, 0.024, mat=DARK, lods=NEAR, sides=10, segs=4, bend=0.012)
round_pole(s, (-1.85, 0, -6.2), (-2.1, 1.15, -6.2), 0.028, 0.024, mat=DARK, lods=NEAR, sides=10, segs=4, bend=0.012)
s.tube((-3.25, 1.08, -6.2), (-1.95, 1.08, -6.2), 0.022, sides=12, mat=IRON, lods=NEAR)
# Olla de hierro torneada suave (24 lados) colgada sobre el fogón.
s.push(-2.6, 0.55, -6.2)
lathe(s, [(0.01, 0.0), (0.12, 0.0), (0.15, 0.05), (0.165, 0.14), (0.155, 0.23), (0.168, 0.245), (0.152, 0.255), (0.01, 0.255)], IRON, 24, (0.4, 0.38, 0.37), NEAR, smooth=True)
s.pop()
s.tube((-2.6, 0.80, -6.2), (-2.6, 1.08, -6.2), 0.008, sides=8, mat=IRON, lods=NEAR)
round_pole(s, (-3.6, 0.2, -7.4), (-1.7, 0.2, -7.55), 0.20, 0.188, mat="bark_log", lods=BOTH, sides=16, segs=5, bend=0.018, rough=0.05, end_mat=PLANK, end_tint=[c * 0.86 for c in CUT])
s.solid((-2.65, 0.2, -7.48), (1.9, 0.4, 0.36), 0.08)
round_pole(s, (-0.95, 0.2, -6.9), (-0.8, 0.2, -5.4), 0.20, 0.188, mat="bark_log", lods=BOTH, sides=16, segs=5, bend=0.016, rough=0.05, end_mat=PLANK, end_tint=[c * 0.86 for c in CUT])
s.solid((-0.88, 0.2, -6.15), (0.36, 0.4, 1.5), 0.1)
wt_lantern(s, 1.1, 2.05, -3.45, arm=(0.0, 0.5), reach=13.0)

with s.aside(155807):
    round_pole(s, (-2.60, 0.0, -5.42), (-2.60, 1.18, -6.20), 0.025, 0.021, mat=DARK, lods=NEAR, sides=10, segs=4, bend=0.012)
    # Tapa de olla suave.
    s.push(-2.60, 0.79, -6.20)
    lathe(s, [(0.165, 0.0), (0.155, 0.022), (0.04, 0.042), (0.012, 0.058)], IRON, 22, (0.46, 0.44, 0.42), NEAR, smooth=True)
    s.pop()
    for dz in (-0.12, -0.06, 0.0, 0.06, 0.12):
        s.tube((-2.38, 0.19, -6.18 + dz), (-2.04, 0.19, -6.18 + dz), 0.007, sides=8, mat=IRON, tint=(0.36, 0.34, 0.32), lods=NEAR)
    coffee_pot(s, -2.22, 0.20, -6.16, 2.1, tint=(0.24, 0.34, 0.44))
    for k in range(5):
        round_pole(s, (-3.68, 0.055 + (k // 3) * 0.085, -5.98 + (k % 3) * 0.095), (-3.22, 0.055 + (k // 3) * 0.085, -5.86 + (k % 3) * 0.095), 0.048, 0.044, mat="bark_log", lods=NEAR, sides=10, segs=2, bend=0.007, end_mat=PLANK, end_tint=CUT)
    s.push(-2.25, 0.39, -7.45)
    lathe(s, [(0.01, 0.0), (0.105, 0.0), (0.126, 0.022), (0.118, 0.024), (0.096, 0.006), (0.01, 0.006)], PAINT, 20, (0.76, 0.78, 0.76), NEAR, smooth=True)
    s.pop()
    tin_can(s, -2.02, 0.39, -7.48, 0.10, 0.038, (0.72, 0.64, 0.50))
    bottle(s, -2.95, 0.39, -7.42, 0.25, 0.036, (0.28, 0.44, 0.22))
    bottle(s, -0.88, 0.39, -5.82, 0.24, 0.035, (0.48, 0.28, 0.16))
    tin_can(s, -0.92, 0.39, -6.08, 0.10, 0.038, (0.64, 0.30, 0.24))
    tin_can(s, -2.92, 0.0, -6.88, 0.10, 0.040, (0.76, 0.72, 0.62), lying=0.7)
    bottle(s, -1.62, 0.0, -5.58, 0.25, 0.036, (0.26, 0.42, 0.22), lying=-0.4)
    wt_chest(s, -1.55, 0.0, -7.08, 0.48, 0.38, 0.38, 0.35, solid=False)
    wt_table(s, 3.35, 0.0, -4.25, w=1.28, d=0.68, h=0.78, yaw=-0.22, solid=True)
    s.push(3.35, 0.78, -4.25, -0.22)
    s.box((-0.14, 0.008, 0.02), (0.62, 0.012, 0.44), CANVAS, (0.96, 0.92, 0.78), NEAR)
    for dx, dz in ((-0.38, -0.15), (0.12, 0.18)):
        smooth_rock(s, (dx, 0.03, dz), (0.07, 0.045, 0.06), "rock_quarry", lods=NEAR, rough=0.16, u_segs=8, v_segs=4)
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
    # Cable grueso negro continuo del generador a la cañería de la pata (+X, -Z).
    pts_gen = [(3.62, 0.36, -1.52), (3.52, 0.12, -1.74), (3.44, 0.025, -1.96), (3.32, 0.025, -2.25), (3.24, 0.025, -2.48), (3.18, 0.025, -2.80), (3.16, 0.06, -2.98), (3.16, 0.28, -3.04)]
    smooth_tube_path(s, pts_gen, 0.017, sides=10, mat=DARK, tint=(0.14, 0.14, 0.16), lods=BOTH)

# --- Leñera, letrina, cajones, tambores, parapeto, cerco y entorno ---------------------------------------------------------
s.chunk("c06")
wt_firewood(s, 5.4, 0.6, math.pi / 2 + 0.05, long=2.6, high=1.15)
wt_stump(s, 5.9, -1.9, 0.32, 0.45, axe=True)
for i in range(7):
    a = R.uniform(0, 6.28)
    x, z = 5.7 + math.cos(a) * R.uniform(0.6, 1.1), -1.9 + math.sin(a) * R.uniform(0.6, 1.1)
    round_pole(s, (x, 0.06, z), (x + math.cos(a * 3) * 0.4, 0.07, z + math.sin(a * 3) * 0.4), 0.07, 0.065, mat="bark_log", lods=NEAR, sides=10, segs=2, bend=0.008, end_mat=PLANK, end_tint=CUT)
# Letrina con paredes de tablas biseladas, chapa sinusoidal y puerta biselada.
s.push(5.6, 0, 5.2, 0.7 + math.pi / 2, roll=0.045)
w, d, h = 0.62, 0.65, 2.1
wt_plank_wall(s, (-w, -d), (w, -d), 0.02, h + 0.18, [(0.14, 0, 1.10, 1.95)], wide=0.20)
wt_plank_wall(s, (-w, d), (w, d), 0.02, h - 0.08, wide=0.20)
wt_plank_wall(s, (-w, -d), (-w, d), 0.02, h, wide=0.20)
wt_plank_wall(s, (w, -d), (w, d), 0.02, h, wide=0.20)
wt_corrugated_sheet(s, (-w - 0.15, h + 0.30, -d - 0.25), (2 * w + 0.3, 0, 0), (0, -0.34, 2 * d + 0.5), curl=0.03, warp=0.008, rows=2, rim=True, screws=True, force_up=True)
s.solid((0, h + 0.15, 0), (2 * w + 0.2, 0.2, 2 * d + 0.4))
bevel_box(s, (0, 0.24, 0.36), (2 * w - 0.06, 0.48, 0.5), PLANK, s.tint(0.10, 0.90), NEAR, bevel=0.012)
s.solid((0, 0.24, 0.36), (2 * w - 0.06, 0.48, 0.5))
s.tube((0, 0.48, 0.34), (0, 0.486, 0.34), 0.14, sides=20, mat=DARK, tint=(0.15, 0.14, 0.13), lods=NEAR)
wt_plank_door(s, (-w + 0.16, -d - 0.02), 0.92, 1.88, 2.2, y=0.06)
s.pop()
# La carga que se soltó de la pluma: cajones biselados, soga suave y latas.
wt_chest(s, -4.7, 0, -0.35, 0.95, 0.6, 0.6, 0.5, broken=True, solid=False)
s.solid((-4.7, 0.2, -0.35), (0.9, 0.4, 0.6), 0.5)
wt_chest(s, -5.5, 0, 0.45, 0.7, 0.5, 0.5, -0.3)
wt_chest(s, -5.42, 0.5, 0.5, 0.55, 0.36, 0.4, 0.4)
wt_coil(s, -4.0, 0, 0.6, 0.30, 3)
for i in range(9):
    a = R.uniform(0, 6.28)
    q = R.uniform(0.5, 1.2)
    tin_can(s, -4.7 + math.cos(a) * q, 0.0, -0.35 + math.sin(a) * q, 0.105, 0.045, (0.8, 0.76, 0.66), lying=a)
wt_drum(s, 4.7, 3.3, tint=(0.44, 0.50, 0.38))
wt_drum(s, 5.1, 2.75, tint=(0.55, 0.28, 0.2))
# Parapeto de bolsas suaves mirando al camino.
for k in range(3):
    for i in range(6 - k):
        a = -0.62 + (i + k * 0.5) * 0.235
        wt_sandbag(s, 3.6 + math.sin(a) * 2.4, k * 0.20, -4.4 - math.cos(a) * 2.4 + 0.6, -a + R.uniform(-0.08, 0.08))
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
    # Tendedero con postes orgánicos, soga continua suave y ropa de 14×12 con pliegues.
    p_a, p_b = Vector((-3.55, 0.0, 4.45)), Vector((-0.35, 0.0, 5.40))
    for p, lean in ((p_a, 0.06), (p_b, -0.08)):
        round_pole(s, (p.x, -0.15, p.z), (p.x + lean, 1.92, p.z + lean), 0.056, 0.044, mat="bark_log", lods=BOTH, sides=10, segs=4, bend=0.014)
    smooth_cable(s, (p_a.x + 0.06, 1.80, p_a.z + 0.06), (p_b.x - 0.08, 1.80, p_b.z - 0.08), 0.16, 0.008, segs=14, sides=8, mat=PLANK, tint=(0.80, 0.72, 0.56), lods=BOTH)
    line_dir = (p_b - p_a).normalized()
    line_nrm = Vector((-line_dir.z, 0, line_dir.x))
    for t0, w_g, h_g, tint_g in ((0.20, 0.44, 0.66, (0.36, 0.46, 0.56)), (0.50, 0.36, 0.54, (0.72, 0.66, 0.52)), (0.76, 0.42, 0.62, (0.58, 0.30, 0.24))):
        y_top = 1.80 - 0.16 * 4 * t0 * (1 - t0)
        c_g = p_a.lerp(p_b, t0)
        wt_cloth(
            s,
            lambda u, v, c_g=c_g, w_g=w_g, h_g=h_g, y_top=y_top: (
                c_g + line_dir * ((u - 0.5) * w_g)
                + line_nrm * (0.045 * math.sin(u * 10.0 + v * 3.5) * v + 0.055 * v + 0.014 * math.cos(u * 18.0) * v * v)
                + Vector((0, y_top - h_g * v, 0))
            ),
            9, 7, tint=tint_g, lods=NEAR, thick=0.009,
            fold_ao=lambda u, v, _p: 0.90 + 0.12 * (0.5 + 0.5 * math.sin(u * 10.0 + v * 3.5)),
        )
        for du in (-w_g * 0.38, w_g * 0.38):
            pin = c_g + line_dir * du
            s.box((pin.x, y_top + 0.02, pin.z), (0.018, 0.055, 0.018), PLANK, (0.90, 0.80, 0.60), NEAR)
    # Cerco rústico perimetral con postes y varas orgánicas suaves.
    fence_runs = [
        ([(6.9, -3.1), (7.6, 0.2), (7.4, 3.6)], {1}),
        ([(3.2, 7.2), (0.1, 7.7), (-3.2, 7.1), (-6.1, 5.1)], {1}),
        ([(-7.4, 1.9), (-7.6, -1.1)], set()),
    ]
    for pts, fallen in fence_runs:
        for i, (px, pz) in enumerate(pts):
            if i == 1 and pts[0][0] == 3.2:
                round_pole(s, (px - 0.5, 0.07, pz), (px + 0.75, 0.07, pz + 0.35), 0.076, 0.068, mat="bark_log", lods=NEAR, sides=8, segs=2, bend=0.014, end_mat=PLANK, end_tint=CUT)
            else:
                round_pole(s, (px, -0.15, pz), (px + s.rng.uniform(-0.10, 0.10), s.rng.uniform(1.05, 1.32), pz + s.rng.uniform(-0.10, 0.10)), 0.082, 0.068, mat="bark_log", lods=BOTH, sides=8, segs=2, bend=0.016, end_mat=PLANK, end_tint=CUT)
        for j, (a, b) in enumerate(zip(pts, pts[1:])):
            if j in fallen:
                round_pole(s, (a[0], 0.45, a[1]), (b[0], 0.06, b[1]), 0.042, 0.036, mat="bark_log", lods=NEAR, sides=7, segs=2, bend=0.016)
            else:
                for ry in (0.48, 0.92):
                    round_pole(s, (a[0], ry, a[1]), (b[0], ry + s.rng.uniform(-0.08, 0.06), b[1]), 0.042, 0.036, mat="bark_log", lods=BOTH if ry > 0.7 else NEAR, sides=7, segs=2, bend=0.016)
    # Escombros: tablas biseladas y chapas acanaladas sinusoidales dobladas.
    debris_planks = [
        (-4.9, 1.35, 0.95, 0.4), (-4.2, 1.65, 1.15, -0.6), (-1.9, 3.65, 1.25, 0.9),
        (4.1, 3.85, 0.85, 0.3), (6.3, -0.85, 1.10, -0.8), (1.4, 4.95, 1.30, 0.2),
        (-5.8, 3.15, 0.95, 1.1), (6.2, -3.95, 1.05, -0.5), (-3.1, -3.45, 0.85, 0.7),
    ]
    for dx, dz, dl, dyaw in debris_planks:
        s.push(dx, 0.025, dz, dyaw, roll=s.rng.uniform(-0.05, 0.05))
        bevel_box(s, (0, 0, 0), (dl, 0.042, 0.19), PLANK, s.tint(0.14, 0.84), NEAR, bevel=0.008, ao_bot=0.78)
        s.pop()
    for sx, sz, syaw, mat_t in ((-5.2, 2.2, 0.6, "corrugated_rust"), (3.8, 4.6, -0.4, "corrugated_grey"), (6.5, 1.4, 1.2, "corrugated_rust"), (-2.2, 5.8, -0.9, "corrugated_rust")):
        s.push(sx, 0.04, sz, syaw, tilt=0.06)
        wt_corrugated_sheet(s, (-0.45, 0.0, -0.55), (0.90, 0.0, 0.0), (0.0, 0.03, 1.10), mat_t, lods=NEAR, curl=0.06, warp=0.018, rows=2, rim=True, force_up=True)
        s.pop()
    for cx, cz in ((-4.6, 1.15), (-5.2, -0.95), (4.35, 3.72), (5.55, 2.45), (-2.4, 3.4)):
        tin_can(s, cx, 0.0, cz, 0.10, 0.04, s.tint(0.2, 0.68), lying=s.rng.uniform(0, 3.14))
    s.tube((4.15, 0.04, 3.55), (4.85, 0.05, 4.10), 0.036, sides=10, mat=IRON, tint=(0.50, 0.42, 0.36), lods=NEAR)
    # Piedras suaves cerradas (sin aristas de cubo) y matas de pasto arqueado en el entorno (~9 m).
    rock_spots = [
        (-3.45, -2.55, 0.38), (3.55, -2.55, 0.36), (-3.55, 3.45, 0.42), (3.50, 3.45, 0.40),
        (-7.1, 0.6, 0.52), (-6.8, 3.5, 0.46), (-4.5, 6.2, 0.55), (-1.4, 7.2, 0.48),
        (2.4, 6.8, 0.52), (6.4, 6.2, 0.44), (7.5, 2.4, 0.50), (7.2, -1.6, 0.46),
        (6.4, -4.9, 0.52), (4.9, -6.7, 0.42), (-4.2, -7.8, 0.44), (-7.5, -2.9, 0.48),
        (2.6, -7.5, 0.34), (7.8, -0.4, 0.42), (-5.6, 5.9, 0.45), (0.8, 6.5, 0.36),
    ]
    for rx, rz, rk in rock_spots:
        smooth_rock(s, (rx, rk * 0.22, rz), (rk, rk * s.rng.uniform(0.55, 0.78), rk * s.rng.uniform(0.75, 1.05)), "rock_quarry", lods=NEAR, rough=0.18, u_segs=8, v_segs=4, yaw=s.rng.uniform(0, 3.14))
    tuft_spots = [
        (-3.55, -3.45), (-2.45, -3.55), (3.55, -3.45), (2.48, -3.48),
        (-3.55, 3.50), (-2.55, 3.45), (3.52, 3.52), (2.55, 3.48),
        (-3.45, 0.95), (-3.50, -1.45), (3.52, 0.45), (3.45, 1.95),
        (-7.35, -3.45), (-7.20, -4.65), (-6.45, -2.05), (-4.55, -2.25),
        (-3.85, -5.45), (-3.95, -7.25), (-1.95, -8.15), (1.75, -6.45),
        (2.65, -6.95), (4.65, -6.55), (5.75, -5.25), (6.55, -3.55),
        (6.45, -1.05), (6.15, 1.45), (6.35, 3.45), (6.95, 4.95),
        (4.55, 6.65), (2.55, 7.25), (0.65, 7.55), (-1.25, 7.45),
        (-3.45, 6.85), (-5.25, 5.85), (-6.65, 4.15), (-7.25, 2.25),
        (-7.45, 0.15), (-6.95, -1.65), (-2.45, 4.95), (0.95, 5.45),
        (2.75, 4.45), (-4.85, 3.25), (-1.65, 6.15), (5.25, 7.15),
        (7.55, 1.15), (7.35, -2.25), (3.85, -7.45), (-5.85, 1.85),
    ]
    for tx, tz in tuft_spots:
        grass_tuft(s, tx, tz, scale=s.rng.uniform(0.85, 1.32), dry=s.rng.uniform(0.35, 0.85))

# Botín: el catre de la cabina, la carpa (arriba) y la punta rota del balcón.
s.spot((-1.74, FLOOR, 0.42), 0.0, 0)
s.spot((3.05, FLOOR, 2.45), math.pi / 2, 2)
s.save(OUT, DATA, "torre de vigía")
