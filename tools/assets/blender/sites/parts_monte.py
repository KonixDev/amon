"""Piezas de campo y de monte para los parajes: pisos y paredes de tablas, techos de chapa livianos, escaleras que se suben,
mampostería de piedra, troncos, árboles secos, muebles y lonas. Las usan `watchtower.py`, `homestead.py`, `chapel.py` y
`sawmill.py`. Todo en los ejes del juego y en el marco local del `Site`; el choque sale junto con lo que se ve."""
import math

from mathutils import Matrix, Vector, noise

from common_site import BOTH, FAR, NEAR, UV, WAVE, WAVE_DEEP, lerp
from parts_rock import lathe, quad, stone, surf

PLANK, DARK, IRON, PAINT, CANVAS = "planks_weathered", "timber_dark", "metal_rust", "metal_painted", "canvas_worn"
CUT = (1.0, 0.84, 0.60)


def heading(a, b):
    """Giro que pone el +x local sobre la línea `a` -> `b` (x, z)."""
    return math.atan2(-(b[1] - a[1]), b[0] - a[0])


def hue(s, spread, base):
    """`Site.tint` con `base` = brillo o color."""
    if isinstance(base, (int, float)):
        base = (base, base * 0.95, base * 0.88)
    return tuple(a * b for a, b in zip(s.tint(spread), base))


def flat(base, k=0.95):
    return tuple(c * k for c in base) if not isinstance(base, (int, float)) else (base * k, base * k * 0.95, base * k * 0.88)


def rects(length, y0, y1, holes):
    """Paños (x0, y0, x1, y1) de una pared recta con sus huecos (x0, y0, x1, y1…); puede haber huecos uno arriba de otro."""
    marks = sorted({0.0, length, *[x for h in holes for x in (h[0], h[2])]})
    out = []
    for x0, x1 in zip(marks, marks[1:]):
        spans = [(y0, y1)]
        for h in holes:
            if h[0] < (x0 + x1) / 2 < h[2]:
                spans = [q for lo, hi in spans for q in ((lo, min(hi, h[1])), (max(lo, h[3]), hi)) if q[1] - q[0] > 0.04]
        out += [(x0, lo, x1, hi) for lo, hi in spans if x1 - x0 > 0.04]
    return out


def cut_floor(x0, x1, z0, z1, holes):
    """Rectángulos (x0, x1, z0, z1) que quedan de un piso con huecos."""
    xs = sorted({x0, x1, *[min(max(x, x0), x1) for h in holes for x in h[:2]]})
    out = []
    for a, b in zip(xs, xs[1:]):
        spans = [(z0, z1)]
        for h in holes:
            if h[0] < (a + b) / 2 < h[1]:
                spans = [s for lo, hi in spans for s in ((lo, min(hi, h[2])), (max(lo, h[3]), hi)) if s[1] - s[0] > 0.04]
        out += [(a, b, lo, hi) for lo, hi in spans if b - a > 0.03]
    return out


# --- Madera -----------------------------------------------------------------------------------------------------------
def deck(s, x0, x1, z0, z1, y, along="x", wide=0.21, thick=0.05, holes=(), mat=PLANK, base=0.95, missing=0.0, solid=0.16, far=True, skip=()):
    """Piso de tablas con la cara de arriba en `y`. `solid` = grueso del choque (0 = sin choque)."""
    lo, hi = (z0, z1) if along == "x" else (x0, x1)
    n = max(1, round((hi - lo) / wide))
    w = (hi - lo) / n
    for i in range(n):
        c = lo + (i + 0.5) * w
        if s.rng.random() < missing:
            continue
        near, far_end = (x0, x1) if along == "x" else (z0, z1)
        joined = [(near, far_end)]
        for h in holes:
            across, run = (h[2:], h[:2]) if along == "x" else (h[:2], h[2:])
            if across[0] < c < across[1]:
                joined = [q for a, b in joined for q in ((a, min(b, run[0])), (max(a, run[1]), b)) if q[1] - q[0] > 0.05]
        for a, b in joined:
            e0 = a if a == near else a + s.rng.uniform(-0.10, 0.02)
            e1 = b if b == far_end else b + s.rng.uniform(-0.02, 0.10)
            m, size = (e0 + e1) / 2, e1 - e0
            at = (m, y - thick / 2 - s.rng.uniform(0, 0.008), c) if along == "x" else (c, y - thick / 2 - s.rng.uniform(0, 0.008), m)
            s.box(at, (size, thick, w - 0.012) if along == "x" else (w - 0.012, thick, size), mat, hue(s, 0.13, base), NEAR, step=3.4, skip=skip)
    for a, b, c, d in cut_floor(x0, x1, z0, z1, holes):
        if far:
            s.box(((a + b) / 2, y - thick / 2, (c + d) / 2), (b - a, thick, d - c), mat, flat(base), FAR)
        if solid:
            s.solid(((a + b) / 2, y - solid / 2, (c + d) / 2), (b - a, solid, d - c))


def plank_wall(s, a, b, y0, y1, holes=(), top=None, wide=0.21, thick=0.035, mat=PLANK, base=0.95, missing=0.0, solid=True, trim=DARK, lods=BOTH):
    """Pared de tablas paradas de `a` a `b` (x, z); se ve de los dos lados. `top(x)` = alto del borde, para los hastiales."""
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
                s.box((c, (lo + hi) / 2, s.rng.uniform(-0.006, 0.006)), (x1 - x0 - 0.008, hi - lo - s.rng.uniform(0, 0.03), thick), mat, hue(s, 0.14, base), NEAR, step=2.4)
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
                    s.box(((h[0] + h[2]) / 2, y, 0), (h[2] - h[0] + 0.16, 0.08, thick + 0.07), trim, lods=NEAR)
            for x in (h[0], h[2]):
                s.box((x, (max(h[1], y0) + h[3]) / 2, 0), (0.08, h[3] - max(h[1], y0), thick + 0.07), trim, lods=NEAR)
    if solid:
        if top is None:
            for x0, lo, x1, hi in rects(L, y0, y1, holes):
                s.solid(((x0 + x1) / 2, (lo + hi) / 2, 0), (x1 - x0, hi - lo, 0.12))
        else:
            step = min(wide, 0.15)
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


def rail(s, points, y, high=1.0, gap=1.4, solid=True, mat=DARK, size=0.08, mids=1, lean=0.0):
    """Baranda de palos por `points` = [(x, z)…]."""
    for a, b in zip(points, points[1:]):
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        s.push(a[0], y, a[1], heading(a, b))
        n = max(1, round(L / gap))
        for i in range(n + 1):
            s.beam((L * i / n, -0.05, 0), (L * i / n, high, lean), size, size, mat, lods=NEAR)
        s.beam((-0.05, high, lean), (L + 0.05, high + s.rng.uniform(-0.03, 0.03), lean), size * 1.2, size * 0.7, mat, lods=BOTH)
        for k in range(mids):
            q = high * (k + 1) / (mids + 1)
            s.beam((0, q, 0.03), (L, q + s.rng.uniform(-0.03, 0.03), 0.03), size * 0.5, size, mat, lods=BOTH if k == 0 else NEAR)
        if solid:
            s.solid((L / 2, high / 2, 0), (L, high, 0.08), open=True)
        s.pop()


def stairs(s, x, y, z, yaw, n, rise, run, wide, rails=(1, 1), mat=PLANK, frame=DARK, solid=0.2, posts=True, treads=True):
    """Tramo que sube hacia el -z local: `n` escalones; el siguiente nivel queda a `(n + 1) * rise`. `rails` = (izquierda, derecha)."""
    s.push(x, y, z, yaw)
    up, far = (n + 1) * rise, n * run
    if treads:
        for i in range(n):
            s.box((0, (i + 1) * rise - 0.025, -(i + 0.5) * run), (wide - 0.02, 0.05, run + 0.03), mat, hue(s, 0.12, 0.98), BOTH, step=2)
    for i in range(n):
        s.solid((0, (i + 1) * rise - solid / 2, -(i + 0.5) * run), (wide, solid, run))
    for e, on in zip((-1, 1), rails):
        s.beam((e * (wide / 2 + 0.02), rise * 0.35 - 0.12, 0.10), (e * (wide / 2 + 0.02), up - rise * 0.6, -far), 0.05, 0.24, frame)
        if not on:
            continue
        q = e * (wide / 2 + 0.02)
        s.beam((q, rise + 0.95, 0.0), (q, up + 0.95 - rise * 0.4, -far), 0.07, 0.07, frame)
        s.beam((q, rise + 0.50, 0.0), (q, up + 0.50 - rise * 0.4, -far), 0.035, 0.09, frame, lods=NEAR)
        if posts:
            for t in (0.03, 0.5, 0.97):
                s.beam((q, up * t, -far * t), (q, rise + (up - rise * 1.4) * t + 0.97, -far * t), 0.07, 0.07, frame, lods=NEAR)
        k = max(1, round(far / 0.9))
        for i in range(k):
            lo, hi = rise + (up - rise) * i / k, rise + (up - rise) * (i + 1) / k
            s.solid((q, (lo + hi + 0.75) / 2, -far * (i + 0.5) / k), (0.07, hi - lo + 0.95, far / k), open=True)
    s.pop()


# --- Chapa --------------------------------------------------------------------------------------------------------------
def tin(s, o, u, v, mat=None, tint=None, lods=BOTH):
    """Chapa acanalada liviana: un quiebre por media onda. Se ve de los dos lados."""
    o, u, v = Vector(o), Vector(u), Vector(v)
    n = u.cross(v).normalized()
    mat, tint = mat or s.pick_sheet(), tint or s.tint(0.16)
    f, g = s.rng.randrange(19) * WAVE * UV, s.rng.random()
    w, L = u.length, v.length
    for lod in lods:
        cols = 1 if lod else max(2, round(w / WAVE * 2))
        for i in range(cols):
            a, b = i / cols, (i + 1) / cols
            la, lb = (0, 0) if lod else ((WAVE_DEEP, -WAVE_DEEP) if i % 2 else (-WAVE_DEEP, WAVE_DEEP))
            pts = [o + u * a + n * la, o + u * b + n * lb, o + u * b + n * lb + v, o + u * a + n * la + v]
            uv = [(f + a * w * UV, g), (f + b * w * UV, g), (f + b * w * UV, g + L * UV), (f + a * w * UV, g + L * UV)]
            s.poly(pts, n, uv, mat, tint, (lod,))
        # Por abajo alcanza con una cara lisa: las ondas se las da el relieve de la textura.
        uv = [(f, g), (f + w * UV, g), (f + w * UV, g + L * UV), (f, g + L * UV)]
        s.poly([p - n * (0.004 if lod else WAVE_DEEP + 0.002) for p in (o, o + u, o + u + v, o + v)], -n, uv, mat, [c * 0.8 for c in tint], (lod,))


def tin_roof(s, o, along, down, rust=0.6, missing=0.0, skip=(), length=2.4, width=0.84):
    """Faldón de chapas encimadas: `o` es una punta de la cumbrera, `along` la recorre y `down` baja hasta el alero."""
    o, along, down = Vector(o), Vector(along), Vector(down)
    n = along.cross(down).normalized()
    n = -n if n.y < 0 else n
    cols, rows = max(1, round(along.length / width)), max(1, math.ceil(down.length / length))
    ua, da, dd = along / cols, down / rows, down.normalized()
    for i in range(cols):
        for k in range(rows):
            if (i, k) in skip or s.rng.random() < missing:
                continue
            slip = s.rng.uniform(-0.03, 0.05) + (0.3 * s.rng.random() if s.rng.random() < 0.06 else 0)
            p = o + ua * i + da * k + n * (0.014 * (rows - k) + 0.008 * (i % 2) + s.rng.uniform(0, 0.004)) + dd * slip
            tin(s, p, ua * 1.05 + dd * s.rng.uniform(-0.012, 0.012), da * (1 + 0.10 / da.length), s.pick_sheet(rust))


def roof_solid(s, c, along, half, low, high, steps=4, thick=0.3, sides=(-1, 1), axis="x"):
    """Techo a dos aguas en escalones chatos: `c` = medio de la cumbrera (x, z), `half` = de la cumbrera al alero."""
    for k in range(steps):
        t = (k + 0.5) / steps
        for e in sides:
            y, q, w = lerp(high, low, t) - thick / 2 + 0.05, e * half * t, half / steps + 0.03
            s.solid((c[0], y, c[1] + q) if axis == "x" else (c[0] + q, y, c[1]), (along, thick, w) if axis == "x" else (w, thick, along))


# --- Piedra -------------------------------------------------------------------------------------------------------------
def masonry(s, a, b, y0, top, holes=(), thick=0.6, mat="stone_rubble", tint=(1.0, 0.98, 0.94), grain=0.7, solid=True, caps=(True, True), chop=None, jag=0.0):
    """Muro de piedra de `a` a `b` (x, z). `top` = alto o función de los metros recorridos. `holes` = (x0, y0, x1, y1, flecha): con
    flecha > 0 el hueco termina en arco sobre `y1`. `chop` = largo de cada caja de choque cuando el borde es irregular."""
    L = math.hypot(b[0] - a[0], b[1] - a[1])
    line = top if callable(top) else (lambda _x: top)
    seed = s.rng.uniform(0, 50)
    noisy = {}

    def rim(x):
        if not jag:
            return line(x)
        key = round(x, 2)
        if key not in noisy:
            noisy[key] = line(x) + jag * noise.noise(Vector((x * 1.9 + seed, seed, 0))) * 1.6
        return max(y0 + 0.02, noisy[key])

    def tone(p):
        k = 0.92 + 0.30 * noise.noise(Vector((p[0] * 0.45 + seed, p[1] * 0.45, seed))) + 0.12 * noise.noise(Vector((p[0] * 2 + seed, p[1] * 2, 3)))
        return tuple(c * k for c in tint)

    def arch(h, x):
        if len(h) < 5 or not h[4]:
            return h[3]
        q = (x - (h[0] + h[2]) / 2) / ((h[2] - h[0]) / 2)
        return h[3] + h[4] * math.sqrt(max(0.0, 1 - q * q))
    s.push(a[0], 0, a[1], heading(a, b))
    t = thick / 2

    def face(pts, n, uv, lod):
        quad(s, pts, Vector(n), uv, mat, [tone(p) for p in pts], (lod,))
    for lod in BOTH:
        g = grain if lod == 0 else 2.4
        marks = {0.0, L}
        for h in holes:
            parts = (8 if lod == 0 else 4) if len(h) > 4 and h[4] else 1
            marks |= {lerp(h[0], h[2], i / parts) for i in range(parts + 1)}
        ordered = sorted(marks)
        for m0, m1 in zip(list(ordered), ordered[1:]):
            n = max(1, round((m1 - m0) / g))
            marks |= {lerp(m0, m1, i / n) for i in range(n + 1)}
        ordered = sorted(marks)
        # La veta de los bordes corre por el largo de verdad: en lo empinado no se estira.
        gone = [0.0, 0.0]
        for x0, x1 in zip(ordered, ordered[1:]):
            if x1 - x0 < 1e-4:
                continue
            c = (x0 + x1) / 2
            spans = [((y0, y0), (rim(x0), rim(x1)), False)]
            for h in holes:
                if h[0] < c < h[2]:
                    lo, hi, _ = spans.pop()
                    if h[1] > y0 + 0.02:
                        spans.append((lo, (min(h[1], hi[0]), min(h[1], hi[1])), False))
                    q = (arch(h, x0), arch(h, x1))
                    if hi[0] > q[0] + 0.01 or hi[1] > q[1] + 0.01:
                        spans.append((q, (max(q[0], hi[0]), max(q[1], hi[1])), True))
            for lo, hi, lintel in spans:
                rows = max(1, math.ceil((max(hi) - min(lo)) / (1.0 if lod == 0 else 5.0)))
                for e in (-1, 1):
                    for k in range(rows):
                        f0, f1 = k / rows, (k + 1) / rows
                        pts = [(x0, lerp(lo[0], hi[0], f0), e * t), (x1, lerp(lo[1], hi[1], f0), e * t), (x1, lerp(lo[1], hi[1], f1), e * t), (x0, lerp(lo[0], hi[0], f1), e * t)]
                        face(pts, (0, 0, e), [(p[0] * UV * e + seed, p[1] * UV) for p in pts], lod)
                pts = [(x0, hi[0], -t), (x1, hi[1], -t), (x1, hi[1], t), (x0, hi[0], t)]
                u0 = gone[0]
                gone[0] = u1 = u0 + math.hypot(x1 - x0, hi[1] - hi[0]) * UV
                face(pts, (0, 1, 0), [(u0, -t * UV), (u1, -t * UV), (u1, t * UV), (u0, t * UV)], lod)
                if lintel:
                    pts = [(x0, lo[0], -t), (x1, lo[1], -t), (x1, lo[1], t), (x0, lo[0], t)]
                    u0 = gone[1]
                    gone[1] = u1 = u0 + math.hypot(x1 - x0, lo[1] - lo[0]) * UV
                    face(pts, (0, -1, 0), [(u0, -t * UV), (u1, -t * UV), (u1, t * UV), (u0, t * UV)], lod)
        ends = [(0.0, y0, rim(0.0), -1)] * bool(caps[0]) + [(L, y0, rim(L), 1)] * bool(caps[1])
        for h in holes:
            for x, e in ((h[0], 1), (h[2], -1)):
                if min(h[3], rim(x)) > h[1]:
                    ends.append((x, max(h[1], y0), min(h[3], rim(x)), e))
        for x, lo, hi, e in ends:
            pts = [(x, lo, -t), (x, lo, t), (x, hi, t), (x, hi, -t)]
            face(pts, (e, 0, 0), [(p[2] * UV, p[1] * UV) for p in pts], lod)
    if solid:
        for x0, lo, x1, hi in rects(L, y0, 99.0, [(*h[:3], h[3] + (h[4] * 0.55 if len(h) > 4 else 0)) for h in holes]):
            n = max(1, round((x1 - x0) / chop)) if chop else 1
            for i in range(n):
                p, q = lerp(x0, x1, i / n), lerp(x0, x1, (i + 1) / n)
                high = min(hi, (rim(p) + rim(q) + rim((p + q) / 2)) / 3) if chop else min(hi, max(rim(p + 0.05), rim(q - 0.05)))
                if high - lo > 0.06:
                    s.solid(((p + q) / 2, (lo + high) / 2, 0), (q - p, high - lo, thick))
    s.pop()


def quoins(s, x, z, y0, y1, wide=0.36, long=0.62, mat="concrete_worn", sx=1, sz=1):
    """Piedras de esquina trabadas. `sx`, `sz` = hacia dónde sigue cada pared desde la esquina."""
    y, k = y0, 0
    while y < y1 - 0.12:
        h = min(s.rng.uniform(0.30, 0.42), y1 - y)
        a, b = (long, wide) if k % 2 else (wide, long)
        s.box((x + sx * (a / 2 - 0.04), y + h / 2, z + sz * (b / 2 - 0.04)), (a, h - 0.02, b), mat, s.tint(0.12, 0.98), NEAR, step=3)
        y, k = y + h, k + 1
    s.box((x + sx * (wide / 2 - 0.03), (y0 + y1) / 2, z + sz * (wide / 2 - 0.03)), (wide, y1 - y0, wide), mat, (0.95, 0.95, 0.92), FAR)


def rubble(s, x, z, r, count, big=0.4, y=0.0, mat="stone_rubble", solid=False):
    """Piedras sueltas de un derrumbe."""
    for _ in range(count):
        a, q = s.rng.uniform(0, 2 * math.pi), r * math.sqrt(s.rng.random())
        k = big * s.rng.uniform(0.4, 1.0)
        px, pz = x + math.cos(a) * q, z + math.sin(a) * q
        stone(s, (px, y + k * 0.22, pz), (k, k * s.rng.uniform(0.5, 0.8), k * s.rng.uniform(0.6, 0.95)), mat, cuts=1, yaw=s.rng.uniform(0, 3), rough=0.2)
        if solid and k > 0.34:
            s.solid((px, y + k * 0.24, pz), (k * 0.8, k * 0.55, k * 0.7))


def mound(s, x, z, rx, rz, h, mat, tint, seed=0.0, sides=18, rings=5, sharp=1.0, solid=True, y=0.0, lods=BOTH):
    """Montón: tierra, aserrín, escombro."""
    def fn(u, v):
        a = 2 * math.pi * u
        k = v * (1 + 0.16 * noise.noise(Vector((math.cos(a) * 1.3 + seed, math.sin(a) * 1.3, seed))))
        up = h * max(0.0, (math.cos(min(1.0, v) * math.pi) + 1) / 2) ** sharp * (1 + 0.18 * noise.noise(Vector((math.cos(a) * v * 2 + seed, math.sin(a) * v * 2, 7))))
        return (x + math.cos(a) * rx * k, y + up - 0.05 * v, z + math.sin(a) * rz * k)
    for lod in lods:
        n, m = (sides, rings) if lod == 0 else (max(6, sides // 2), 2)
        surf(s, fn, [i / n for i in range(n + 1)], [k / m for k in range(m + 1)], mat, tint, (lod,), lambda u, v, p: (p.x * UV, p.z * UV))
    if solid:
        for lo, hi, k in ((0.0, 0.42, 1.18), (0.42, 0.85, 0.72)):
            if h * hi > 0.18:
                s.solid((x, y + h * (lo + hi) / 2, z), (rx * k, h * (hi - lo), rz * k))


# --- Troncos y árboles ----------------------------------------------------------------------------------------------------
def log(s, a, b, r, sides=9, tint=None, lods=BOTH, taper=0.94):
    """Tronco con corteza y las dos puntas aserradas."""
    a, b = Vector(a), Vector(b)
    s.tube(a, b, r, r * taper, sides=sides, mat="bark_log", tint=tint or s.tint(0.14, 0.95), caps=False, lods=lods)
    z = (b - a).normalized()
    x = z.orthogonal().normalized()
    y = z.cross(x)
    cut = [c * s.rng.uniform(0.75, 1.0) for c in CUT]
    for lod in lods:
        n = sides if lod == 0 else max(5, sides // 2)
        for p, q, e in ((a, r, -1), (b, r * taper, 1)):
            ds = [x * math.cos(2 * math.pi * i / n) + y * math.sin(2 * math.pi * i / n) for i in range(n)]
            s.poly([p + d * q for d in ds], z * e, [(d.dot(x) * q * UV, d.dot(y) * q * UV) for d in ds], PLANK, cut, (lod,))


def log_stack(s, x, z, yaw, rows, r, length, y=0.0, solid=True, sides=9, posts=True, base=None):
    """Troncos trabados en pirámide, a lo largo del z local. `rows` = cuántos por capa, de abajo hacia arriba. Cada capa es un escalón."""
    s.push(x, y, z, yaw)
    step = r * math.sqrt(3)
    for k, n in enumerate(rows):
        cy = r + k * step
        for i in range(n):
            q = (i - (n - 1) / 2) * 2 * r
            d, j = s.rng.uniform(-0.16, 0.16), s.rng.uniform(-0.03, 0.03)
            log(s, (q + j, cy, -length / 2 + d), (q - j, cy, length / 2 + d + s.rng.uniform(-0.1, 0.1)), r * s.rng.uniform(0.95, 1.0), sides)
        if solid:
            low = 0.0 if k == 0 else cy - step + r * 0.9
            s.solid((0, (low + cy + r * 0.9) / 2, 0), (n * 2 * r - r * 0.35, cy + r * 0.9 - low, length))
    if posts:
        w = rows[0] * r + 0.10
        for e in (-1, 1):
            for q in (-length * 0.32, length * 0.32):
                s.beam((e * w, -0.3, q), (e * (w + 0.10), r * 2.9, q), 0.14, 0.14, DARK)
    s.pop()


def dry_tree(s, x, z, high, r, spread=0.5, limbs=9, start=0.3, rise=0.6, solid=True, lean=0.03, twigs=3, tint=(0.80, 0.78, 0.76)):
    """Árbol seco. `rise` = cuánto suben las ramas (1 = pegadas al tronco, como el álamo)."""
    R = s.rng
    pts = [Vector((x, -0.2, z))]
    parts = 5
    lx, lz = R.uniform(-1, 1) * lean, R.uniform(-1, 1) * lean
    for i in range(1, parts + 1):
        t = i / parts
        pts.append(Vector((x + lx * high * t + R.uniform(-1, 1) * r * 0.7, high * t, z + lz * high * t + R.uniform(-1, 1) * r * 0.7)))
    rad = [r * (1 - 0.86 * (i / parts) ** 0.9) for i in range(parts + 1)]
    # De una sola pieza: en tramos sueltos, cada quiebre abría una rendija.
    around = max(1, round(2 * math.pi * r * UV))

    def bark(u, v):
        k = min(parts - 1, int(v))
        c, q = pts[k].lerp(pts[k + 1], v - k), lerp(rad[k], rad[k + 1], v - k) * (1.25 if v < 0.01 else 1.0)
        return (c.x + math.cos(2 * math.pi * u) * q, c.y, c.z + math.sin(2 * math.pi * u) * q)
    for lod in BOTH:
        n = 9 if lod == 0 else 5
        surf(s, bark, [i / n for i in range(n + 1)], [0, 0.3, 1, 2, 3, 4, 5] if lod == 0 else [0, 2, 5], "bark_log", tint, (lod,), lambda u, v, p: (u * around, p.y * UV), flip=True)
    for i in range(limbs):
        t = lerp(start, 0.95, (i + R.random() * 0.6) / limbs)
        k = min(parts - 1, int(t * parts))
        o = pts[k].lerp(pts[k + 1], t * parts - k)
        a = i * 2.4 + R.uniform(-0.4, 0.4)
        size = high * spread * (1.15 - t) * R.uniform(0.7, 1.1)
        d = Vector((math.cos(a) * (1 - rise), rise, math.sin(a) * (1 - rise))).normalized()
        q = r * 0.42 * (1.2 - t)
        m = o + d * size * 0.5
        e = m + (d + Vector((R.uniform(-0.3, 0.3), 0.25, R.uniform(-0.3, 0.3)))).normalized() * size * 0.5
        s.tube(o, m, q, q * 0.65, sides=5, mat="bark_log", tint=tint, caps=False)
        s.tube(m, e, q * 0.65, 0.012, sides=4, mat="bark_log", tint=tint, caps=False, lods=NEAR)
        for j in range(twigs):
            f = o.lerp(m, R.uniform(0.4, 1.0)) if j % 2 else m.lerp(e, R.uniform(0.1, 0.8))
            g = f + (d + Vector((R.uniform(-1, 1), R.uniform(-0.1, 0.7), R.uniform(-1, 1))) * 0.8).normalized() * size * R.uniform(0.2, 0.42)
            s.tube(f, g, q * 0.32, 0.008, sides=3, mat="bark_log", tint=tint, caps=False, lods=NEAR)
    if solid:
        trunk_h = max(3.0, high * 0.85)
        cx = (pts[0].x + pts[4].x) / 2
        cz = (pts[0].z + pts[4].z) / 2
        s.solid((cx, trunk_h / 2 - 0.1, cz), (r * 1.6, trunk_h, r * 1.6))


def stump(s, x, z, r=0.3, h=0.42, axe=False, solid=True):
    s.tube((x, -0.05, z), (x, h * 0.25, z), r * 1.25, r * 1.02, sides=10, mat="bark_log", caps=False)
    log(s, (x, h * 0.25, z), (x, h, z), r * 1.02, 10)
    if axe:
        s.beam((x + 0.02, h + 0.02, z), (x + 0.42, h + 0.42, z + 0.16), 0.035, 0.05, PLANK, (0.95, 0.8, 0.6), NEAR)
        s.box((x + 0.03, h + 0.05, z), (0.20, 0.13, 0.035), IRON, (0.8, 0.8, 0.85), NEAR)
    if solid:
        s.solid((x, h / 2, z), (r * 1.8, h, r * 1.8))


def firewood(s, x, z, yaw, long=2.0, high=1.0, deep=0.42, y=0.0, solid=True, back=True):
    """Leña estibada: rajas a lo largo del z local, entre dos parantes."""
    s.push(x, y, z, yaw)
    r = 0.085
    cols, rows = int(long / (r * 2)), int(high / (r * 1.75))
    for k in range(rows):
        for i in range(cols - (k % 2)):
            if k == rows - 1 and s.rng.random() < 0.5:
                continue
            q = -long / 2 + r + i * r * 2 + (k % 2) * r
            d = s.rng.uniform(-0.04, 0.04)
            rr = r * s.rng.uniform(0.8, 1.02)
            for e in (-1, 1) if back else (-1,):
                pts = [(q + math.cos(a) * rr, r + k * r * 1.75 + math.sin(a) * rr, e * deep / 2 + d) for a in [2 * math.pi * j / 6 + k for j in range(6)]]
                s.poly(pts, (0, 0, e), [(p[0] * 0.5, p[1] * 0.5) for p in pts], PLANK, [c * s.rng.uniform(0.65, 1.0) for c in CUT], NEAR)
            if k == rows - 1 or i in (0, cols - 1 - (k % 2)):
                s.tube((q, r + k * r * 1.75, -deep / 2 + d), (q, r + k * r * 1.75, deep / 2 + d), rr, sides=6, mat="bark_log", caps=False, lods=NEAR)
    top = rows * r * 1.75
    s.box((0, top / 2 - 0.05, 0), (long - 0.10, top - 0.12, deep - 0.08), "bark_log", (0.45, 0.42, 0.38), BOTH, step=3)
    for e in (-1, 1):
        s.beam((e * (long / 2 + 0.05), -0.2, 0), (e * (long / 2 + 0.09), top + 0.15, 0), 0.09, 0.09, DARK)
    if solid:
        s.solid((0, top / 2, 0), (long + 0.1, top, deep))
    s.pop()


def poles(s, points, high=1.25, bars=3, gap=2.2, solid=True, gone=(), mat="bark_log", tint=(0.80, 0.76, 0.72), thick=0.10):
    """Cerco de palos por `points` = [(x, z)…]. `gone` = tramos sin choque ni varas."""
    for j, (a, b) in enumerate(zip(points, points[1:])):
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        s.push(a[0], 0, a[1], heading(a, b))
        n = max(1, round(L / gap))
        for i in range(n + 1):
            if i == n and j < len(points) - 2:
                continue
            q = L * i / n
            s.tube((q, -0.3, 0), (q + s.rng.uniform(-0.05, 0.05), high + s.rng.uniform(0.05, 0.22), s.rng.uniform(-0.05, 0.05)), thick, thick * 0.85, sides=6, mat=mat, tint=tint, lods=BOTH)
        if j not in gone:
            for i in range(n):
                for k in range(bars):
                    y = high * (k + 0.75) / bars
                    drop = -0.5 * y if s.rng.random() < 0.08 else 0.0
                    s.tube((L * i / n - 0.12, y + s.rng.uniform(-0.05, 0.05), 0.09), (L * (i + 1) / n + 0.12, y + s.rng.uniform(-0.05, 0.05) + drop, 0.09), 0.052, 0.040, sides=5, mat=mat, tint=tint, lods=BOTH if k == bars - 1 else NEAR, caps=False)
            if solid:
                s.solid((L / 2, high / 2, 0.05), (L, high, 0.16), open=True)
        s.pop()


# --- Muebles y cosas ------------------------------------------------------------------------------------------------------
def table(s, x, y, z, w=1.4, d=0.75, h=0.78, yaw=0.0, base=0.9, solid=True, bench=False):
    s.push(x, y, z, yaw)
    n = max(3, round(d / 0.19))
    for i in range(n):
        s.box((0, h - 0.02, -d / 2 + (i + 0.5) * d / n), (w, 0.04, d / n - 0.008), PLANK, hue(s, 0.13, base), NEAR, step=3)
    s.box((0, h - 0.02, 0), (w, 0.04, d), PLANK, flat(base, 1.0), FAR)
    for sx in (-1, 1):
        for sz in (-1, 1):
            s.box((sx * (w / 2 - 0.09), h / 2 - 0.02, sz * (d / 2 - 0.08)), (0.07, h - 0.04, 0.07), DARK, lods=NEAR)
        s.box((sx * (w / 2 - 0.09), h - 0.09, 0), (0.04, 0.09, d - 0.16), DARK, lods=NEAR)
    if solid:
        s.solid((0, h - 0.04, 0), (w, 0.08, d))
    s.pop()


def chair(s, x, y, z, yaw=0.0, fallen=False, tint=0.85):
    s.push(x, y, z, yaw)
    if fallen:
        s.push(0, 0.21, 0, 0, 0, math.pi / 2)
        s.push(0, -0.45, 0)
    s.box((0, 0.45, 0), (0.42, 0.035, 0.40), PLANK, s.tint(0.1, tint), BOTH)
    for sx in (-1, 1):
        s.box((sx * 0.18, 0.22, -0.17), (0.045, 0.44, 0.045), DARK, lods=NEAR)
        s.beam((sx * 0.18, 0, 0.17), (sx * 0.18, 0.95, 0.23), 0.045, 0.045, DARK, lods=NEAR)
    for h in (0.62, 0.85):
        s.box((0, h, 0.21), (0.36, 0.09, 0.02), PLANK, s.tint(0.1, tint), NEAR)
    if fallen:
        s.pop()
        s.pop()
    s.pop()


def bunk(s, x, y, z, yaw=0.0, long=1.9, wide=0.85, blanket=(0.55, 0.32, 0.26), high=0.42, solid=True):
    """Catre con colchón vencido y una manta corrida; la cabecera hacia -z."""
    s.push(x, y, z, yaw)
    for sx in (-1, 1):
        for sz in (-1, 1):
            s.box((sx * (wide / 2 - 0.04), high * 0.6 if sz > 0 else high * 0.95, sz * (long / 2 - 0.04)), (0.07, high * 1.2 if sz > 0 else high * 1.9, 0.07), DARK, lods=NEAR)
        s.box((sx * (wide / 2 - 0.02), high - 0.06, 0), (0.04, 0.12, long - 0.1), DARK, lods=NEAR)
    s.box((0, high + 0.35, -long / 2 + 0.03), (wide - 0.1, 0.12, 0.03), PLANK, lods=NEAR)

    def quilt(u, v):
        return ((u - 0.5) * wide * 1.02, high + 0.15 + 0.03 * noise.noise(Vector((u * 5, v * 7, x))) - 0.20 * max(0.0, abs(u - 0.5) * 2 - 0.86) * 5, (v - 0.5) * long)
    s.box((0, high + 0.05, 0), (wide - 0.06, 0.16, long - 0.1), CANVAS, (0.92, 0.88, 0.78), BOTH, step=3)
    surf(s, quilt, [i / 6 for i in range(7)], [0.36 + 0.64 * k / 6 for k in range(7)], CANVAS, blanket, NEAR, lambda u, v, p: (p.x * UV * 2, p.z * UV * 2), flip=True)
    stone(s, (0, high + 0.19, -long / 2 + 0.26), (wide * 0.7, 0.14, 0.34), CANVAS, (0.95, 0.92, 0.85), NEAR, 0.05, 1)
    if solid:
        s.solid((0, (high + 0.14) / 2, 0), (wide, high + 0.14, long))
    s.pop()


def stove(s, x, y, z, yaw=0.0, pipe=2.4, w=0.95, d=0.6, h=0.82):
    """Cocina a leña: cuerpo de fundición, hornallas, puertas, baranda y caño. El frente hacia -z."""
    s.push(x, y, z, yaw)
    black = (0.42, 0.40, 0.40)
    s.box((0, h / 2 + 0.05, 0), (w, h - 0.12, d), IRON, black, BOTH, step=0.5)
    s.box((0, h, 0), (w + 0.06, 0.05, d + 0.05), IRON, (0.62, 0.58, 0.55), BOTH, step=2)
    for sx in (-1, 1):
        for sz in (-1, 1):
            s.box((sx * (w / 2 - 0.05), 0.05, sz * (d / 2 - 0.05)), (0.06, 0.12, 0.06), IRON, black, NEAR)
        s.tube((sx * w * 0.24, h + 0.02, -0.05), (sx * w * 0.24, h + 0.035, -0.05), 0.12, sides=12, mat=IRON, tint=(0.5, 0.48, 0.47), lods=NEAR)
    s.box((-w * 0.24, h * 0.55, -d / 2 - 0.012), (w * 0.38, h * 0.36, 0.024), IRON, (0.6, 0.55, 0.52), NEAR)
    s.box((w * 0.20, h * 0.5, -d / 2 - 0.012), (w * 0.44, h * 0.52, 0.024), IRON, (0.6, 0.55, 0.52), NEAR)
    s.beam((-w / 2, h - 0.06, -d / 2 - 0.05), (w / 2, h - 0.06, -d / 2 - 0.05), 0.022, 0.022, IRON, (1, 0.95, 0.9), NEAR)
    s.tube((w * 0.24, h, 0.12), (w * 0.24, h + pipe, 0.12), 0.075, sides=9, mat=IRON, tint=(0.62, 0.55, 0.5), caps=False)
    s.tube((-w * 0.24, h + 0.035, -0.05), (-w * 0.24, h + 0.19, -0.05), 0.12, 0.09, sides=12, mat=PAINT, tint=(0.35, 0.42, 0.55), lods=NEAR)
    s.solid((0, h / 2, 0), (w, h, d))
    s.pop()


def chest(s, x, y, z, w=0.6, h=0.42, d=0.42, yaw=0.0, tint=None, solid=True, broken=False, mat=PLANK):
    """Cajón de tablas con listones; `broken` = reventado, sin tapa."""
    s.push(x, y, z, yaw)
    tint = tint or s.tint(0.14, 0.95)
    if broken:
        for sz in (-1, 1):
            s.push(0, h / 2, sz * d / 2, 0, sz * s.rng.uniform(0.0, 0.35))
            s.box((0, 0, 0), (w, h, 0.02), mat, tint, NEAR)
            s.pop()
        s.box((-w / 2, h * 0.42, 0), (0.02, h * 0.84, d), mat, tint, NEAR)
        s.box((0, 0.015, 0), (w, 0.03, d), mat, tint, NEAR)
    else:
        s.box((0, h / 2, 0), (w, h, d), mat, tint, BOTH if max(w, h) > 0.5 else NEAR, step=2)
        for sx in (-1, 1):
            for e in (-1, 1):
                s.box((sx * (w / 2 - 0.05), h / 2, e * (d / 2 + 0.01)), (0.07, h + 0.01, 0.02), DARK, lods=NEAR)
    if solid:
        s.solid((0, h / 2, 0), (w, h, d))
    s.pop()


def sandbag(s, x, y, z, yaw=0.0, k=1.0, tint=None):
    stone(s, (x, y + 0.10 * k, z), (0.57 * k, 0.23 * k, 0.36 * k), CANVAS, tint or s.tint(0.20, 0.74), BOTH, 0.07, 1, yaw=yaw)


def cloth(s, fn, nu, nv, mat=CANVAS, tint=(0.6, 0.62, 0.5), lods=BOTH, keep=None):
    """Lona `fn(u, v)`, u y v de 0 a 1, vista de los dos lados."""
    for lod in lods:
        a, b = (nu, nv) if lod == 0 else (max(1, nu // 3), max(1, nv // 3))
        us, vs = [i / a for i in range(a + 1)], [k / b for k in range(b + 1)]
        p, q = Vector(fn(0.5, 0.5)), (Vector(fn(0.52, 0.5)) - Vector(fn(0.5, 0.5))).cross(Vector(fn(0.5, 0.52)) - Vector(fn(0.5, 0.5))).normalized()
        del p
        uv = lambda u, v, w: ((w.x + w.y * 0.3) * UV, (w.z + w.y) * UV)
        surf(s, fn, us, vs, mat, tint, (lod,), uv, keep if lod == 0 else None)
        surf(s, lambda u, v: Vector(fn(u, v)) - q * 0.012, us, vs, mat, [c * 0.75 for c in tint], (lod,), uv, keep if lod == 0 else None, flip=True)


def campfire(s, x, z, r=0.5, ash=True):
    """Fogón apagado: ruedo de piedras, ceniza y leños quemados."""
    if ash:
        mound(s, x, z, r * 0.9, r * 0.9, 0.07, "gravel_ballast", (0.30, 0.29, 0.28), seed=x, sides=10, rings=2, solid=False, lods=NEAR)
    for i in range(9):
        a = 2 * math.pi * i / 9 + s.rng.uniform(-0.1, 0.1)
        k = s.rng.uniform(0.22, 0.32)
        stone(s, (x + math.cos(a) * r, 0.07, z + math.sin(a) * r), (k, k * 0.75, k * 0.85), "rock_quarry", cuts=1, yaw=a, lods=NEAR)
    for i in range(4):
        a = i * 1.7 + 0.4
        s.tube((x + math.cos(a) * r * 0.72, 0.05, z + math.sin(a) * r * 0.72), (x - math.cos(a) * 0.07, 0.20, z - math.sin(a) * 0.07), 0.045, 0.03, sides=6, mat="bark_log", tint=(0.22, 0.20, 0.19), lods=NEAR)


def spoked(s, x, y, z, r, w=0.10, spokes=10, yaw=0.0, lean=0.0, mat=PLANK, tint=None, hub=0.11, rim=0.075, tyre=True):
    """Rueda de rayos parada, con el eje a lo largo del x local."""
    tint = tint or s.tint(0.1, 0.85)
    s.push(x, y, z, yaw, 0, lean + math.pi / 2)
    lathe(s, [(r - rim, -w / 2), (r, -w / 2), (r, w / 2), (r - rim, w / 2), (r - rim, -w / 2)], mat, 18, tint, BOTH, smooth=False)
    if tyre:
        lathe(s, [(r + 0.012, -w / 2 - 0.004), (r + 0.012, w / 2 + 0.004)], IRON, 18, (0.7, 0.65, 0.6), NEAR, smooth=False)
    s.tube((0, -w * 1.1, 0), (0, w * 1.1, 0), hub, sides=9, mat=mat, tint=tint, lods=NEAR)
    for i in range(spokes):
        a = 2 * math.pi * i / spokes
        s.beam((math.cos(a) * hub * 0.8, 0, math.sin(a) * hub * 0.8), (math.cos(a) * (r - rim * 0.6), 0, math.sin(a) * (r - rim * 0.6)), 0.05, 0.05, mat, tint, NEAR)
    s.pop()


def cross(s, x, z, high=1.1, yaw=0.0, lean=0.0, tip=0.0, mat=DARK, size=0.09, y=0.0, solid=True, wide=0.62, tint=None, lods=BOTH):
    s.push(x, y, z, yaw, tip, lean)
    s.box((0, high / 2 - 0.15, 0), (size, high + 0.3, size * 0.7), mat, tint, lods, step=3)
    s.box((0, high * 0.70, 0), (high * wide, size, size * 0.62), mat, tint, lods, step=3)
    if solid:
        s.solid((0, high / 2, 0), (size * 1.6, high, size * 1.6))
    s.pop()


def cable(s, a, b, sag=0.3, r=0.012, n=6, mat=IRON, tint=(0.5, 0.48, 0.46), lods=NEAR):
    a, b = Vector(a), Vector(b)
    prev = a
    for i in range(1, n + 1):
        t = i / n
        q = a.lerp(b, t) - Vector((0, sag * 4 * t * (1 - t), 0))
        s.tube(prev, q, r, sides=4, mat=mat, tint=tint, caps=False, lods=lods)
        prev = q


def tyre(s, x, y, z, r=0.42, w=0.24, yaw=0.0, lying=False, hub=PAINT, hub_tint=(0.5, 0.2, 0.15)):
    """Cubierta con su llanta, eje a lo largo del x local (o acostada)."""
    s.push(x, y, z, yaw, 0, 0 if lying else math.pi / 2)
    rubber = (0.30, 0.30, 0.31)
    lathe(s, [(r * 0.56, -w * 0.42), (r * 0.72, -w / 2), (r * 0.94, -w * 0.46), (r, -w * 0.28), (r, w * 0.28), (r * 0.94, w * 0.46), (r * 0.72, w / 2), (r * 0.56, w * 0.42)], DARK, 18, rubber)
    if hub:
        lathe(s, [(r * 0.58, w * 0.40), (r * 0.52, w * 0.18), (r * 0.22, w * 0.14), (r * 0.16, w * 0.34), (0.005, w * 0.34)], hub, 14, hub_tint, BOTH, smooth=False)
        lathe(s, [(0.005, -w * 0.30), (r * 0.56, -w * 0.30)], hub, 14, hub_tint, BOTH, smooth=False)
    s.pop()


def gable_solid(s, a, b, y0, eave, peak, steps=3, thick=0.12, holes=()):
    """Choque del triángulo de un hastial de `a` a `b` (x, z): escalones hasta la cumbrera. `holes` = (x0, y0, x1, y1) locales."""
    L = math.hypot(b[0] - a[0], b[1] - a[1])
    s.push(a[0], 0, a[1], heading(a, b))
    for k in range(steps):
        lo, hi = max(lerp(eave, peak, k / steps), y0), lerp(eave, peak, (k + 1) / steps)
        if hi - lo <= 0.04:
            continue
        w = L * (1 - (k + 0.5) / steps)
        if not holes:
            s.solid((L / 2, (lo + hi) / 2, 0), (w, hi - lo, thick))
        else:
            sx0, sx1 = (L - w) / 2, (L + w) / 2
            local_holes = [(max(0.0, h[0] - sx0), h[1], min(w, h[2] - sx0), h[3]) for h in holes if h[2] > sx0 and h[0] < sx1 and h[3] > lo and h[1] < hi]
            for rx0, rlo, rx1, rhi in rects(w, lo, hi, local_holes):
                s.solid((sx0 + (rx0 + rx1) / 2, (rlo + rhi) / 2, 0), (rx1 - rx0, rhi - rlo, thick))
    s.pop()


class painted:
    """Mientras dura, todo lo que pide su tono al `Site` sale de ese color: `with painted(s, (1, 0.9, 0.7)): s.sheet_wall(…)`."""
    def __init__(self, s, color):
        self.s, self.color, self.plain = s, color, s.tint

    def __enter__(self):
        self.s.tint = lambda spread=0.12, base=1.0: tuple(a * b for a, b in zip(self.plain(spread, base), self.color))

    def __exit__(self, *_):
        self.s.tint = self.plain


def bones(s, x, z, yaw=0.0, k=1.0):
    """Osamenta de oveja."""
    white = (1.0, 0.97, 0.88)
    s.push(x, 0, z, yaw)
    s.tube((0, 0.14 * k, -0.5 * k), (0, 0.10 * k, 0.5 * k), 0.022 * k, sides=5, mat="plaster_damp", tint=white, lods=NEAR)
    for i in range(6):
        q = (-0.32 + i * 0.11) * k
        for e in (-1, 1):
            prev = Vector((0, 0.14 * k, q))
            for j in range(1, 4):
                a = j / 3 * 1.9
                p = Vector((e * math.sin(a) * 0.17 * k, (0.14 + 0.10 * math.sin(a) - 0.13 * (j / 3) ** 2) * k, q + 0.02 * j))
                s.tube(prev, p, 0.010 * k, sides=4, mat="plaster_damp", tint=white, caps=False, lods=NEAR)
                prev = p
    stone(s, (0.05 * k, 0.09 * k, -0.68 * k), (0.15 * k, 0.17 * k, 0.28 * k), "plaster_damp", white, NEAR, 0.1, 1)
    for e in (-1, 1):
        s.beam((e * 0.2 * k, 0.02, 0.3 * k), (e * 0.36 * k, 0.03, 0.62 * k), 0.022, 0.022, "plaster_damp", white, NEAR)
    s.pop()


def lying(s, a, b, r, sides=10):
    """Tronco suelto en el suelo de `a` a `b` (x, z), con su caja de choque."""
    log(s, (a[0], r, a[1]), (b[0], r, b[1]), r, sides)
    s.solid(((a[0] + b[0]) / 2, r * 0.95, (a[1] + b[1]) / 2), (math.hypot(b[0] - a[0], b[1] - a[1]), r * 1.9, r * 1.7), heading(a, b))
