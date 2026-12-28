"""Lo que se apoya en el piso o en una pared. Origen en el centro de la base; frente = +Y de Blender = -Z en el juego."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
from mathutils import Matrix, Vector, noise
import kit
from common import Builder, cli, export, join_all, only, reset, triangles
from kit import X, Y, Z, bind, bolt, box, cyl, fit, flat, from_builder, lathe, levels, loft, pipe, place, prism, rest, rng, rot, scan, smooth_path, strap, tube

SRC, OUT, NAME, LIMITS = cli()
FRONT = rot("Z", 180)


def small_box():
    body = scan("wooden_crate_01", lambda n: not n.endswith(("lid", "latch")), 2950)
    lid = scan("wooden_crate_01", lambda n: n.endswith(("lid", "latch")), 860)
    at = kit.fit_all((body, lid), (0.9, 0.491, 0.5), FRONT)
    for o in (body, lid):
        place(o, (0, 0.0045, 0))
    bare = [kit.duplicate(o, "bare") for o in (body, lid)]
    # El escaneo no trae bisagras: dos de correa, con el nudo justo en el eje.
    axis = at((0, -0.196, 0.299)) + Y * 0.0045
    top = at((0, 0, 0.329)).z

    def fixed(x):
        cyl((x - 0.036, axis.y, axis.z), (x - 0.0125, axis.y, axis.z), 0.0088, "worn", sides=10, bevel=0.001, uv=5)
        cyl((x + 0.0125, axis.y, axis.z), (x + 0.036, axis.y, axis.z), 0.0088, "worn", sides=10, bevel=0.001, uv=5)
        box((0.072, 0.005, 0.085), (x, axis.y - 0.001, axis.z - 0.046), "worn", bevel=0.0015, uv=5)
        for k in (-1, 1):
            bolt((x + k * 0.022, axis.y - 0.003, axis.z - 0.066), (0, -1, 0), 0.0065, "worn")

    def moving(x):
        cyl((x - 0.0115, axis.y, axis.z), (x + 0.0115, axis.y, axis.z), 0.0088, "worn", sides=10, bevel=0.001, uv=5)
        y, z, t = axis.y - 0.0025, axis.z, 0.0045
        prism([(y - t, z), (y - t, top - 0.012), (y + 0.010, top + t), (y + 0.150, top + t), (y + 0.150, top - 0.001), (y + 0.013, top - 0.001), (y, top - 0.015), (y, z)], 0.036, "worn", (x, 0, 0), None, 0.001, 5)
        for d in (0.05, 0.12):
            bolt((x, y + d, top + t), (0, 0, 1), 0.0065, "worn")

    def far_body():
        # Reducidas, las tablas dejan ranuras en las esquinas: atras va un marco del color de la madera.
        x, y, _ = at((0.335, 0.183, 0))
        kit.painted_as(kit.rings([(2 * x, 2 * y, 0.012), (2 * x, 2 * y, axis.z - 0.004)], "sleeve"), bare[0])
        kit.reduce(bare[0], 295, "far")
        bpy.data.objects.remove(bare[0])
        for s in (-0.27, 0.27):
            box((0.072, 0.005, 0.085), (s, axis.y - 0.001, axis.z - 0.046), "worn", uv=5)

    def far_lid():
        kit.reduce(bare[1], 88, "far")
        bpy.data.objects.remove(bare[1])
        for s in (-0.27, 0.27):
            box((0.036, 0.160, 0.004), (s, axis.y + 0.075, top + 0.0025), "worn", uv=5)
    return with_iron(body, fixed, 0.27), with_iron(lid, moving, 0.27), axis, (1150, 400, 115), far_body, far_lid


def with_iron(obj, build, x):
    """`obj` con el mismo herraje en -x y en x."""
    return merge(obj, kit.gather(lambda: [build(s * x) for s in (-1, 1)]))


def merge(obj, other):
    only(obj)
    other.select_set(True)
    bpy.ops.object.join()
    return obj


def large_box():
    body = scan("wooden_military_crate", lambda n: not n.endswith(("lid", "latch")), 2800)
    lid = scan("wooden_military_crate", lambda n: n.endswith(("lid", "latch")), 1400)
    at = kit.fit_all((body, lid), (1.7, 0.8, 0.8), FRONT)
    return body, lid, at((0, -0.231, 0.415)), (1400, 480, 130)


def scrap_crate():
    """Cajon militar cerrado sobre dos tirantes, con unos fierros en el fondo."""
    body = scan("old_military_crate", lambda n: n.endswith(("crate_b", "latch_b")), 2150)
    lid = scan("old_military_crate", lambda n: n.endswith(("lid_a", "loop_a")), 1100)
    # En la escena van uno al lado del otro.
    place(lid, (1, 0, 0))
    rise = 0.075
    at = kit.fit_all((body, lid), (1.0, 0.58, 0.455), FRONT)
    for o in (body, lid):
        place(o, (0, 0, rise))
    floor = at((0, 0, 0.048)).z + rise

    def inside():
        for x in (-0.31, 0.31):
            box((0.105, 0.535, rise + 0.02), (x, 0, (rise + 0.02) / 2), "planks", bevel=0.008, uv=2)
        for x, y, turn, ln, r, mat in ((-0.20, 0.06, 12, 0.21, 0.013, "rust"), (-0.12, -0.09, -24, 0.17, 0.010, "worn"), (0.21, 0.02, 78, 0.13, 0.016, "rust"), (0.27, -0.07, 35, 0.12, 0.008, "worn")):
            d = rot("Z", turn) @ X * ln
            a = Vector((x, y, floor + r))
            cyl(a - d, a + d + Z * 0.012, r, mat, sides=8)
        # Recortes de chapa doblada: (centro, largo, vuelo, alto del doblez, giro).
        for x, y, ln, d, h, turn, mat in ((-0.27, -0.05, 0.20, 0.07, 0.030, 18, "rust"), (0.10, 0.11, 0.17, 0.06, 0.018, -12, "worn"), (0.34, 0.11, 0.11, 0.05, 0.035, 48, "rust"), (-0.06, -0.06, 0.12, 0.05, 0.022, 62, "worn")):
            prism([(-d, 0), (-d * 0.2, h), (d, h * 0.35), (d, h * 0.35 + 0.005), (-d * 0.2, h + 0.006), (-d, 0.005)], ln, mat, (x, y, floor + 0.004), rot("Z", turn) @ rot("Y", 4), 0, 4)
        for x, y, r, turn in ((0.09, -0.09, 0.060, rot("X", 13)), (-0.35, 0.12, 0.046, rot("Y", 16))):
            gear(Vector((x, y, floor + 0.026)), r, turn, 7)
        # Rollo de alambre y unas tuercas sueltas.
        tube([(0.215 + (0.062 + 0.004 * math.sin(i * 1.9)) * math.cos(i * 0.62), -0.10 + (0.058 + 0.004 * math.cos(i * 1.3)) * math.sin(i * 0.62), floor + 0.008 + 0.0011 * i) for i in range(28)], 0.0042, "rust", 4)
        for x, y in ((-0.05, 0.09), (0.02, 0.05), (-0.20, 0.14), (0.38, -0.02), (-0.40, -0.12)):
            bolt((x, y, floor + 0.006), (0.15, 0.1, 1), 0.013, "worn")
    merge(body, kit.gather(inside))
    return body, lid, at((0, -0.216, 0.251)) + Z * rise, (1100, 400, 175)


def gear(at, r, turn, teeth=9, mat="rust"):
    bm = bmesh.new()
    pts = []
    for i in range(teeth * 4):
        a = i / (teeth * 4) * 2 * math.pi
        k = r if i % 4 in (1, 2) else r * 0.8
        pts.append((k * math.cos(a), k * math.sin(a)))
    hole = [(r * 0.28 * math.cos(i / len(pts) * 2 * math.pi), r * 0.28 * math.sin(i / len(pts) * 2 * math.pi)) for i in range(len(pts))]
    h = r * 0.14
    ring = [[bm.verts.new((x, y, z)) for x, y in loop] for loop, z in ((hole, -h), (pts, -h), (pts, h), (hole, h))]
    n = len(pts)
    for k in range(4):
        p, q = ring[k], ring[(k + 1) % 4]
        for i in range(n):
            bm.faces.new((p[i], p[(i + 1) % n], q[(i + 1) % n], q[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return kit.finish(bm, mat, at, turn, 5)


def sleeping_bag():
    """Bolsa acolchada, abierta arriba: se ven el forro y la almohada enrollada."""
    mouth = 0.34

    def width(y):
        return 0.398 * (1 - 0.30 * max(0.0, (abs(y) - 0.72) / 0.28) ** 2.6) - (0.03 if y < -0.4 else 0) * min(1, (-y - 0.4) / 0.3)

    def height(x, y, open_part):
        edge = max(0.0, 1 - abs(x / width(y)) ** 4.5) ** 0.55
        ends = max(0.0, 1 - abs(y) ** 26) ** 0.5
        # Canales de relleno cada 22 cm, con la costura hundida.
        seam = abs(math.sin((y - mouth) * math.pi / 0.22)) ** 0.6
        puff = 0.040 + 0.012 * seam if open_part else 0.058 + 0.056 * seam
        lump = 0.012 * noise.noise(Vector((x * 5, y * 5, 1))) + 0.006 * noise.noise(Vector((x * 14, y * 12, 4)))
        return max(0.004, (puff + lump) * edge * ends)
    for mat, y0, y1, ny in (("blanket", -1.0, mouth, 42), ("lining", mouth - 0.03, 1.0, 16)):
        b = Builder()
        rows = []
        for j in range(ny + 1):
            y = y0 + (y1 - y0) * j / ny
            row = []
            for i in range(17):
                k = i / 8 - 1
                k = math.copysign(abs(k) ** 0.75, k)
                x = width(y) * k
                row.append(b.vert((x, y, height(x, y, mat == "lining")), (x * 2.6, y * 2.6), (0, 0, 1)))
            rows.append(row)
        b.grid(rows, 0)
        from_builder(b, [mat], 80)
    # Boca doblada hacia afuera, con el forro a la vista.
    hem = []
    for i in range(15):
        k = i / 7 - 1
        fall = max(0.0, 1 - abs(k) ** 5)
        hem.append(((0.392 * k, mouth - 0.03 + 0.012 * math.sin(i * 1.3), 0.030 + 0.062 * fall ** 0.6), 0.085, 0.020 + 0.028 * fall))
    loft(hem, "lining", 12, 2.2, 3, 0.8, 0.15, 80)
    pillow = [((-0.25 + 0.50 * i / 10, 0.74 + 0.006 * math.sin(i), 0.092), 0.115 * k, 0.050 * k) for i, k in
              ((i, max(0.4, 1 - abs(i / 5 - 1) ** 5)) for i in range(11))]
    loft(pillow, "sack", 14, 2.3, 3, 0.8, 0.2, 80)
    for x in (-0.13, 0.13):
        strap([(x + 0.014, 0.0), (x - 0.014, 0.0), (x - 0.014, 0.075), (x + 0.014, 0.075)], -0.985, -0.955, "hide", 0.002)


def tool_cupboard():
    cab = scan("painted_wooden_cabinet_02")
    fit(cab, (1.0, 0.5, 2.0), FRONT)
    # El fondo de los estantes, a la vista: herramientas y repuestos.
    lo, hi = kit.bounds(cab)
    back = -0.10
    def shelf(z):
        hit, p, *_ = cab.ray_cast(Vector((0.0, back, z)), Vector((0, 0, -1)))
        return p.z if hit else z
    levels_z = sorted({round(shelf(z), 3) for z in (1.02, 1.12, 1.25, 1.35, 1.5, 1.6, 1.75)})
    spots = [z for i, z in enumerate(levels_z) if i == 0 or z - levels_z[i - 1] > 0.12]
    def put(obj, x, z, y=back):
        l, h = kit.bounds(obj)
        place(obj, (x - (l.x + h.x) / 2, y - (l.y + h.y) / 2, z - l.z))
    put(scan("oil_tin", limit=300, turn=rot("Z", 20), scale=0.95), 0.2, spots[0])
    put(scan("ammo_box", limit=420, turn=rot("Z", 78), scale=1.0), -0.12, spots[0])
    put(scan("cross_pein_hammer", limit=300, turn=rot("Y", 90), scale=1.0), 0.03, spots[1])
    put(cyl((0, 0, 0), (0, 0, 0.12), 0.04, "worn", sides=14, bevel=0.003), -0.2, spots[1])
    put(cyl((0, 0, 0), (0, 0, 0.09), 0.033, "rust", sides=12, bevel=0.003), 0.22, spots[-1])
    put(tube([(0.055 * math.cos(i * 0.5), 0.055 * math.sin(i * 0.5), i * 0.0011) for i in range(38)], 0.007, "string", 5), -0.12, spots[-1])


def campfire():
    ring = scan("stone_fire_pit", limit=1250)
    lo, hi = kit.bounds(ring)
    place(ring, (-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, 0))
    # La mitad de abajo del escaneo va enterrada: se aplasta hasta el piso.
    for v in ring.data.vertices:
        v.co = Vector((v.co.x * 0.62, v.co.y * 0.62, max(0.0, v.co.z * 0.62 + 0.055)))
    kit.shade(ring, 45)
    flat("embers", (0.13, 0.022, 0.008), 0.95)
    lathe([(0.27, 0.03), (0.2, 0.06), (0.1, 0.085), (0, 0.095)], "coal", sides=18, uv=5, angle=80)
    for i in range(9):
        a = i * 2.4
        d = 0.06 + 0.016 * i
        box((0.05, 0.036, 0.034), (d * math.cos(a), d * math.sin(a), 0.098 - d * 0.18), "embers" if i % 3 == 0 else "coal", rot("Z", i * 50) @ rot("X", i * 33), 0.008, 6, 0.006)
    # Leña en pabellon, carbonizada en la punta de arriba.
    for i in range(7):
        a = math.radians(i * 360 / 7 + rng.uniform(-9, 9))
        foot = Vector((0.30 * math.cos(a), 0.30 * math.sin(a), 0.075))
        head = Vector((-0.05 * math.cos(a) + rng.uniform(-0.02, 0.02), -0.05 * math.sin(a), 0.34 + rng.uniform(-0.02, 0.05)))
        r = rng.uniform(0.024, 0.034)
        cut = foot.lerp(head, 0.45)
        loft([(foot, r, r), (foot.lerp(cut, 0.5) + Z * 0.004, r * 1.06, r), (cut, r * 0.97, r * 0.95)], "bark", 9, 2, 3, 1, 0.3, 70)
        loft([(cut - (cut - foot) * 0.01, r, r * 0.98), (cut.lerp(head, 0.5), r * 0.9, r * 0.92), (head, r * 0.62, r * 0.66)], "coal", 9, 2, 6, 1, 0.45, 70)


def furnace():
    """Horno cuadrado de piedra en hiladas, con boca de fundicion y caño de chapa."""
    courses, top = 6, 1.12
    def half(z):
        return 0.55 - 0.115 * (z / top) ** 1.6
    k = (half(top) - 0.035) / (half(0) - 0.035)
    box((2 * half(0) - 0.07, 2 * half(0) - 0.07, top - 0.01), (0, 0, (top - 0.01) / 2), "mortar", uv=2, taper=(k, k))
    flat("bore", (0.012, 0.011, 0.010), 0.95)
    flat("embers", (0.13, 0.022, 0.008), 0.95)
    h = top / courses
    for c in range(courses):
        z = h * (c + 0.5)
        w = half(z)
        t = 0.16
        for side in range(4):
            turn = rot("Z", 90 * side)
            # Las hiladas se traban: cada lado entrega una esquina al siguiente.
            a, b = (-w, w - t) if c % 2 else (-w + t, w)
            n = 3 if (c + side) % 2 else 2
            cuts = [a] + sorted(a + (b - a) * (i + rng.uniform(-0.12, 0.12)) / n for i in range(1, n)) + [b]
            for p, q in zip(cuts, cuts[1:]):
                # La boca queda libre al frente.
                if side == 0 and 1 <= c <= 3:
                    if p > -0.2 and q < 0.2:
                        continue
                    if p < -0.2 < q:
                        q = -0.2
                    elif p < 0.2 < q:
                        p = 0.2
                    if q - p < 0.03:
                        continue
                box((q - p - 0.012, t, h - 0.012), turn @ Vector(((p + q) / 2, w - t / 2 + rng.uniform(-0.006, 0.01), z)), "stone",
                    turn @ rot("X", 4 + 2.5 * c * 0.5), 0.016, 2.2, 0.009)
    box((0.96, 0.96, 0.075), (0, 0, top + 0.03), "stone", rot("Z", 1), 0.016, 2.0, 0.006)
    # Boca: marco, reja y brasas.
    y = half(0.45) + 0.012
    for x in (-0.2, 0.2):
        box((0.05, 0.05, 0.52), (x, y, 0.46), "rust", bevel=0.006)
    box((0.45, 0.055, 0.05), (0, y, 0.73), "rust", bevel=0.006)
    box((0.50, 0.12, 0.035), (0, y + 0.02, 0.205), "rust", bevel=0.006)
    box((0.36, 0.012, 0.50), (0, 0.472, 0.46), "bore")
    lathe([(0.17, 0), (0.1, 0.05), (0, 0.065)], "embers", (0, y - 0.05, 0.222), rot("X", 0), 12, 5, 80)
    for x in (-0.09, 0, 0.09):
        cyl((x, y + 0.006, 0.23), (x, y + 0.006, 0.72), 0.009, "rust", sides=6)
    # Caño con sombrero.
    lathe([(0.17, 0), (0.17, 0.02), (0.115, 0.05), (0.105, 0.06), (0.105, 0.27), (0.112, 0.275), (0.112, 0.29), (0.095, 0.29), (0.095, 0.2), (0, 0.2)], "rust", (0, 0, top + 0.06), None, 16, 3)
    lathe([(0.0, 0.395), (0.15, 0.345), (0.145, 0.34), (0, 0.38)], "rust", (0, 0, top + 0.0), None, 14, 3)
    for k in range(3):
        a = k * 2.09
        cyl((0.10 * math.cos(a), 0.10 * math.sin(a), top + 0.32), (0.11 * math.cos(a), 0.11 * math.sin(a), top + 0.36), 0.006, "rust", sides=5)


def furnace_far():
    top, courses = 1.12, 6
    for c in range(courses):
        a, b = (0.55 - 0.115 * (k / courses) ** 1.6 for k in (c, c + 1))
        box((2 * a, 2 * a, top / courses), (0, 0, top / courses * (c + 0.5)), "stone", rot("Z", 90 * c), uv=2.2, taper=(b / a, b / a))
    box((0.96, 0.96, 0.075), (0, 0, top + 0.03), "stone", uv=2)
    box((0.45, 0.1, 0.55), (0, 0.5, 0.47), "rust")
    box((0.36, 0.02, 0.44), (0, 0.555, 0.47), "bore")
    box((0.32, 0.03, 0.05), (0, 0.56, 0.26), "embers")
    cyl((0, 0, top + 0.05), (0, 0, 1.5), 0.115, "rust", sides=8)


def tool_cupboard_far():
    fit(scan("painted_wooden_cabinet_02", lambda n: True, glass=False), (1.0, 0.5, 2.0), FRONT)


def plank(size, at, turn=None, mat="planks"):
    return box(size, at, mat, turn, 0.004, 1.4, 0.0025)


TOP = 0.86


def put(obj, x, y, z=TOP):
    lo, hi = kit.bounds(obj)
    return place(obj, (x - (lo.x + hi.x) / 2, y - (lo.y + hi.y) / 2, z - lo.z))


def vice(x, y, limit, z=TOP):
    return put(scan("bench_vice_01", lambda n: "vice" in n, limit, turn=rot("Z", 180), scale=1.05), x, y, z)


def workbench_1():
    """Mesa de tablas y tirantes, con morsa, serrucho y martillo."""
    for i in range(5):
        plank((2.0 - rng.uniform(0, 0.03), 0.174, 0.055), (rng.uniform(-0.006, 0.006), -0.36 + 0.18 * i, TOP - 0.0275))
    for x in (-0.86, 0.86):
        for y in (-0.35, 0.35):
            plank((0.10, 0.10, TOP - 0.05), (x, y, (TOP - 0.05) / 2))
        plank((0.06, 0.72, 0.11), (x, 0, TOP - 0.115))
        plank((0.06, 0.72, 0.08), (x, 0, 0.2))
    for y in (-0.36, 0.36):
        plank((1.76, 0.05, 0.12), (0, y, TOP - 0.12))
    for i in range(3):
        plank((1.84, 0.2, 0.03), (0, -0.22 + 0.22 * i, 0.255))
    for s in (-1, 1):
        plank((0.055, 0.04, 0.95), (s * 0.5, -0.40, 0.5), rot("Y", s * 52))
    vice(-0.68, 0.24, 700)
    put(scan("handsaw_wood", limit=330, turn=rot("Z", 74) @ rot("Y", 90)), 0.12, 0.10)
    put(scan("cross_pein_hammer", limit=330, turn=rot("Z", -28) @ rot("X", -90), scale=1.15), 0.66, 0.16)
    put(plank((0.34, 0.12, 0.05), (0, 0, 0), rot("Z", 12)), 0.45, -0.25)
    put(cyl((0, 0, 0), (0, 0, 0.12), 0.045, "rust", sides=14, bevel=0.003), -0.25, -0.28)
    put(box((0.42, 0.3, 0.22), (0, 0, 0), "planks", rot("Z", 7), 0.006, 1.6), 0.45, -0.02, 0.27)


def frame(mat="gunmetal"):
    """Armazon de perfil soldado."""
    for x in (-0.95, 0.95):
        for y in (-0.4, 0.4):
            box((0.055, 0.055, TOP - 0.04), (x, y, (TOP - 0.04) / 2), mat, bevel=0.005)
            box((0.10, 0.10, 0.012), (x, y, 0.006), "worn", bevel=0.002)
        for z in (0.16, TOP - 0.085):
            box((0.04, 0.75, 0.05), (x, 0, z), mat, bevel=0.004)
    for y in (-0.4, 0.4):
        for z in (0.16, TOP - 0.085):
            box((1.85, 0.04, 0.05), (0, y, z), mat, bevel=0.004)


def workbench_2():
    """Banco de perfil y chapa, con agujereadora, morsa y caja de herramientas."""
    frame()
    box((2.0, 0.9, 0.045), (0, 0, TOP - 0.0225), "worn", bevel=0.006, uv=1.3)
    box((1.86, 0.74, 0.02), (0, 0, 0.195), "rust", bevel=0.003, uv=1.5)
    # Cajonera colgada.
    box((0.52, 0.72, 0.42), (0.62, 0.0, 0.585), "olive", bevel=0.006, uv=1.6)
    for z in (0.49, 0.68):
        box((0.47, 0.014, 0.165), (0.62, 0.364, z), "olive", bevel=0.005, uv=1.6)
        tube([(0.54, 0.372, z + 0.03), (0.54, 0.39, z + 0.03), (0.70, 0.39, z + 0.03), (0.70, 0.372, z + 0.03)], 0.006, "worn", 5)
    put(scan("old_drill_press", lambda n: "cable" not in n, 850, turn=FRONT, scale=0.62), 0.62, -0.16)
    vice(-0.72, 0.24, 480)
    put(scan("metal_toolbox", limit=560, turn=rot("Z", 168)), -0.1, -0.2)
    put(scan("combination_wrench", limit=110, turn=rot("Z", 70)), 0.1, 0.24)
    for x, y in ((-0.6, 0.0), (-0.3, 0.05)):
        cyl((x - 0.2, y - 0.2, 0.245), (x + 0.2, y - 0.17, 0.245), 0.04, "rust", sides=10, bevel=0.003)


def workbench_3():
    """Puesto completo: gabinete de chapa, panel con herramientas, lampara, tester y morsa."""
    box((2.0, 0.9, 0.05), (0, 0, TOP - 0.025), "worn", bevel=0.007, uv=1.3)
    for s in (-1, 1):
        box((0.62, 0.8, TOP - 0.11), (s * 0.66, 0, (TOP - 0.11) / 2 + 0.06), "olive", bevel=0.008, uv=1.5)
        box((0.58, 0.72, 0.06), (s * 0.66, 0, 0.03), "gunmetal")
    for z, h in ((0.71, 0.14), (0.53, 0.18), (0.27, 0.30)):
        for s in (-1, 1):
            box((0.56, 0.016, h), (s * 0.66, 0.404, z), "olive", bevel=0.005, uv=1.5)
            box((0.2, 0.022, 0.022), (s * 0.66, 0.422, z + h * 0.2), "worn", bevel=0.004)
    box((0.72, 0.03, 0.6), (0, -0.36, 0.5), "gunmetal", bevel=0.004)
    box((0.70, 0.72, 0.03), (0, 0.0, 0.18), "gunmetal", bevel=0.004)
    cyl((-0.02, 0.06, 0.2), (-0.02, 0.06, 0.52), 0.12, "red", sides=14, bevel=0.02)
    cyl((-0.02, 0.06, 0.52), (-0.02, 0.06, 0.57), 0.035, "worn", sides=8)
    # Panel de atras.
    box((1.96, 0.025, 0.56), (0, -0.425, TOP + 0.29), "gunmetal", bevel=0.004, uv=1.6)
    for x in (-0.96, 0, 0.96):
        box((0.045, 0.045, 0.62), (x, -0.43, TOP + 0.31), "worn", bevel=0.004)
    def hang(obj, x, z):
        lo, hi = kit.bounds(obj)
        place(obj, (x - (lo.x + hi.x) / 2, -0.408 - lo.y, z - (lo.z + hi.z) / 2))
    hang(scan("cross_pein_hammer", limit=230, turn=rot("Y", 0), scale=1.1), -0.78, TOP + 0.33)
    hang(scan("combination_wrench", limit=130, turn=rot("X", 90), scale=1.1), -0.58, TOP + 0.33)
    hang(scan("combination_wrench", limit=100, turn=rot("X", 90), scale=0.85), -0.47, TOP + 0.33)
    hang(scan("handsaw_wood", limit=230, turn=rot("X", 8) @ rot("Z", 90), scale=0.9), 0.45, TOP + 0.40)
    put(scan("retro_multimeter", lambda n: "cables" not in n, 340, turn=rot("Z", 196), scale=1.05), 0.22, -0.22)
    put(scan("metal_toolbox", limit=440, turn=rot("Z", 172)), 0.68, -0.18)
    vice(-0.74, 0.24, 420)
    # Lampara de brazo.
    lathe([(0.06, 0), (0.06, 0.012), (0.02, 0.02), (0, 0.02)], "gunmetal", (-0.28, -0.25, TOP), None, 12)
    tube([(-0.28, -0.25, TOP + 0.015), (-0.36, -0.27, TOP + 0.28), (-0.2, -0.12, TOP + 0.45)], 0.008, "worn", 5)
    flat("glass", (0.50, 0.46, 0.36), 0.35)
    aim = rot("X", 150) @ rot("Y", 14)
    lathe([(0.018, -0.06), (0.026, -0.02), (0.07, 0.05), (0.066, 0.05), (0.02, 0.0), (0, 0.0)], "yellow", (-0.2, -0.12, TOP + 0.45), aim, 12)
    lathe([(0.03, 0.02), (0.02, 0.045), (0, 0.05)], "glass", (-0.2, -0.12, TOP + 0.45), aim, 8)


def lantern():
    lamp = scan("Lantern_01", limit=2950)
    flat("m_Lantern_01_glass", (0.45, 0.38, 0.25), 0.2)
    lo, hi = kit.bounds(lamp)
    place(lamp, (-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z))
    place(lamp, scale=1.28)


def homemade_bomb():
    """Dos latas de aceite rellenas, cinchadas, con bulones atados como metralla y una sola mecha."""
    for x, turn in ((-0.066, FRONT), (0.066, rot("Z", 0))):
        place(fit(scan("oil_tin", limit=640), (0.126, 0.165, 0.178), turn), (x, 0, 0))
    # Bulones contra la chapa, sujetos con cinta de arpillera.
    for s in (-1, 1):
        for i in range(4):
            y = -0.051 + 0.034 * i
            cyl((s * 0.133, y, 0.032), (s * 0.133, y, 0.128), 0.0068, "rust", sides=6)
            cyl((s * 0.133, y, 0.128), (s * 0.133, y, 0.137), 0.0125, "worn", sides=6)
    ring = []
    for i in range(32):
        c, q = math.cos(i / 32 * 2 * math.pi), math.sin(i / 32 * 2 * math.pi)
        r = (abs(c / 0.1405) ** 6 + abs(q / 0.0865) ** 6) ** (-1 / 6)
        ring.append((r * c, r * q))
    for z in (0.055, 0.103):
        strap(ring, -z - 0.0115, -z + 0.0115, "sack", 0.0022, rot("X", -90), uv=6)
    # Las mechas salen de los dos picos y se trenzan en una.
    for x, y in ((-0.066, 0.045), (0.066, -0.045)):
        lathe([(0.02, 0), (0.02, 0.011), (0.011, 0.016), (0, 0.016)], "burnt", (x, y, 0.166), None, 12)
        tube(smooth_path([(x, y, 0.175), (x * 0.95, y, 0.2), (x * 0.45, y * 0.5, 0.214), (0, 0, 0.205)], 5), 0.0052, "string", 6, 14)
    tube(smooth_path([(0, 0, 0.205), (0.012, 0.03, 0.212), (0.03, 0.062, 0.205), (0.04, 0.085, 0.186)], 5), 0.0066, "string", 7, 14)
    tube([(0.0385, 0.082, 0.1895), (0.043, 0.0905, 0.178), (0.0445, 0.094, 0.168)], 0.0072, "burnt", 7, 14)


def explosive_charge():
    """Panes envueltos en lona y cinchados sobre una tabla, con despertador y cables."""
    box((0.30, 0.025, 0.24), (0, 0, 0), "planks", bevel=0.003, uv=2.5)
    for i in range(3):
        loft([((-0.135 + 0.27 * k / 6, 0.045 + 0.002 * math.sin(k * 2 + i), -0.076 + 0.076 * i), 0.034 * (0.8 if k in (0, 6) else 1), 0.036 * (0.86 if k in (0, 6) else 1)) for k in range(7)],
                             "blanket" if i != 1 else "sack", 14, 5, 3, 0.8, 0.10, 45)
    for o in bpy.data.objects:
        place(o, scale=(1.14, 1, 1))
    for x in (-0.1, 0.1):
        tube(smooth_path([(x, 0.0, 0.122), (x, 0.045, 0.121), (x, 0.081, 0.09), (x, 0.0835, 0.0), (x, 0.081, -0.09), (x, 0.045, -0.121), (x, 0.0, -0.122)], 3), 0.0055, "hide", 6)
        box((0.022, 0.008, 0.026), (x, 0.0885, 0.036), "worn", bevel=0.002)
    clock = scan("alarm_clock_01", None, 950, turn=FRONT, scale=0.86, glass=False)
    lo, hi = kit.bounds(clock)
    place(clock, (-(lo.x + hi.x) / 2, 0.078 - lo.y, -0.078 - lo.z))
    for i, (mat, x0, x1, z1) in enumerate((("red", -0.03, -0.135, 0.076), ("red", 0.03, 0.133, 0.07), ("wire", 0.015, 0.14, -0.07), ("brass", -0.015, -0.137, -0.066))):
        tube(smooth_path([(x0, 0.09, 0.045 if z1 > 0 else -0.06), (x0 * 1.6, 0.118, z1 * 0.9), (x1 * 0.85, 0.105, z1 * 1.25), (x1, 0.075, z1), (x1 * 1.05, 0.045, z1 * 0.9)], 4), 0.0028, mat, 5, 8)


def code_lock():
    """Placa con teclado de 12 teclas y pasador. El dorso apoya en y = 0; se cuelga de la cara de la puerta."""
    box((0.115, 0.012, 0.185), (0, 0.006, 0), "worn", bevel=0.003, uv=6)
    box((0.096, 0.030, 0.165), (0, 0.025, 0), "gunmetal", bevel=0.006, uv=6)
    flat("screen", (0.05, 0.075, 0.055), 0.25)
    flat("light", (0.35, 0.03, 0.02), 0.3)
    flat("key", (0.20, 0.195, 0.17), 0.7)
    box((0.066, 0.004, 0.026), (-0.006, 0.0405, 0.055), "worn", bevel=0.001, uv=6)
    box((0.056, 0.004, 0.018), (-0.006, 0.0422, 0.055), "screen", bevel=0.001)
    lathe([(0.0042, 0), (0.0042, 0.003), (0.002, 0.0055), (0, 0.006)], "light", (0.0365, 0.0395, 0.055), rot("X", -90), 10)
    for r in range(4):
        for c in range(3):
            box((0.0205, 0.009, 0.0185), (-0.0265 + 0.0265 * c, 0.0425, 0.026 - 0.0245 * r), "key", bevel=0.0022)
    for x in (-0.049, 0.049):
        for z in (-0.084, 0.084):
            bolt((x, 0.013, z), (0, 1, 0), 0.0055, "rust")
    # Pasador hacia el marco.
    cyl((-0.10, 0.022, -0.03), (-0.045, 0.022, -0.03), 0.0095, "worn", sides=12, bevel=0.0015)
    cyl((-0.10, 0.022, 0.03), (-0.045, 0.022, 0.03), 0.0095, "worn", sides=12, bevel=0.0015)


def recycler():
    """Trituradora: tolva arriba, volante y motor al costado, salida al frente."""
    flat("bore", (0.012, 0.011, 0.010), 0.95)
    for x in (-0.55, 0.45):
        for y in (-0.4, 0.4):
            box((0.10, 0.10, 0.42), (x, y, 0.21), "gunmetal", bevel=0.006)
            box((0.17, 0.17, 0.02), (x, y, 0.01), "worn", bevel=0.004)
        box((0.07, 0.75, 0.08), (x, 0, 0.12), "gunmetal", bevel=0.005)
    box((1.18, 0.98, 0.08), (-0.05, 0, 0.44), "gunmetal", bevel=0.008, uv=1.5)
    # Cuerpo y costillas.
    box((1.06, 0.86, 0.80), (-0.05, 0, 0.88), "yellow", bevel=0.018, uv=1.0)
    for x in (-0.5, -0.05, 0.40):
        for s in (-1, 1):
            box((0.05, 0.04, 0.78), (x, s * 0.445, 0.88), "gunmetal", bevel=0.005)
    box((1.12, 0.92, 0.05), (-0.05, 0, 1.30), "gunmetal", bevel=0.008, uv=1.5)
    # Tolva abierta con dientes adentro.
    h0, h1 = Vector((0.36, 0.28)), Vector((0.53, 0.45))
    z0, z1 = 1.32, 1.86
    for (nx, ny) in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        b = Builder()
        t = Vector((-ny, nx))
        def corner(h, side, z, inset=0.0):
            return Vector((nx * (h.x - inset) + t.x * side * (h.x - inset) - 0.05, ny * (h.y - inset) + t.y * side * (h.y - inset), z))
        n = Vector((nx, ny, -0.35)).normalized()
        for inset, sgn in ((0, 1), (0.022, -1)):
            pts = [corner(h0, -1, z0, inset), corner(h0, 1, z0, inset), corner(h1, 1, z1, inset), corner(h1, -1, z1, inset)]
            ids = [b.vert(p, ((p.x if nx == 0 else p.y) * 1.2, p.z * 1.2), n * sgn) for p in pts]
            b.face(ids if sgn > 0 else ids[::-1], 0)
        from_builder(b, ["yellow"], 30)
        ln = (h1.x if nx == 0 else h1.y) * 2 + 0.06
        at = (nx * h1.x - 0.05, ny * h1.y, z1)
        box((0.05, ln, 0.05) if nx else (ln, 0.05, 0.05), at, "gunmetal", bevel=0.006)
    for s in (-1, 1):
        cyl((-0.42, s * 0.12, 1.40), (0.32, s * 0.12, 1.40), 0.075, "worn", sides=10)
        for k in range(6):
            gear(Vector((-0.36 + 0.124 * k, s * 0.12, 1.40)), 0.135, rot("Y", 90), 5, "rust")
    box((0.72, 0.56, 0.01), (-0.05, 0, 1.33), "bore")
    # Boca de salida con bandeja.
    box((0.50, 0.03, 0.26), (-0.18, 0.44, 0.68), "bore")
    for x in (-0.45, 0.09):
        box((0.04, 0.10, 0.32), (x, 0.47, 0.68), "worn", bevel=0.005)
    box((0.58, 0.12, 0.04), (-0.18, 0.475, 0.84), "worn", bevel=0.005)
    box((0.56, 0.30, 0.025), (-0.18, 0.52, 0.535), "worn", rot("X", -16), 0.004)
    # Volante, correa y motor.
    x = 0.52
    lathe([(0.0, 0), (0.06, 0), (0.06, 0.02), (0.22, 0.025), (0.23, 0.0), (0.27, 0.0), (0.275, 0.07), (0.23, 0.075), (0.22, 0.045), (0.06, 0.05), (0.05, 0.09), (0, 0.09)], "rust", (x - 0.02, -0.02, 1.0), rot("Y", 90), 22, 2)
    cyl((x + 0.0, 0.10, 0.60), (x + 0.10, 0.10, 0.60), 0.075, "worn", sides=14, bevel=0.006)
    box((0.30, 0.34, 0.05), (0.56, 0.10, 0.455), "gunmetal", bevel=0.006)
    cyl((0.60, -0.11, 0.60), (0.60, 0.27, 0.60), 0.115, "olive", sides=16, bevel=0.012, uv=2)
    for s, cz in ((-1, 0), (1, 0)):
        tube([(x + 0.045, -0.02 + s * 0.27, 1.0), (x + 0.045, 0.10 + s * 0.075, 0.60)], 0.016, "burnt", 5)
    for k in range(5):
        box((0.012, 0.42, 0.03), (-0.582, 0, 0.72 + 0.075 * k), "bore")
    for o in bpy.data.objects:
        place(o, scale=(1.17, 0.86, 0.845))
    # Tablero.
    box((0.21, 0.05, 0.28), (0.31, 0.398, 0.82), "gunmetal", bevel=0.006)
    flat("light", (0.35, 0.03, 0.02), 0.3)
    flat("go", (0.04, 0.22, 0.07), 0.4)
    flat("dial", (0.38, 0.36, 0.30), 0.5)
    for x, z, r, mat in ((0.262, 0.765, 0.022, "light"), (0.358, 0.765, 0.022, "go"), (0.31, 0.88, 0.045, "dial")):
        lathe([(r * 1.3, 0), (r * 1.3, 0.008), (r * 1.05, 0.012)], "worn", (x, 0.421, z), rot("X", -90), 12)
        lathe([(r * 1.05, 0.006), (r * 0.9, 0.018 if mat != "dial" else 0.009), (0, 0.02 if mat != "dial" else 0.009)], mat, (x, 0.421, z), rot("X", -90), 12)


def recycler_far():
    flat("bore", (0.012, 0.011, 0.010), 0.95)
    for x in (-0.7, 0.47):
        for y in (-0.36, 0.33):
            box((0.12, 0.10, 0.36), (x, y, 0.18), "gunmetal")
    box((1.38, 0.84, 0.07), (-0.11, -0.02, 0.37), "gunmetal")
    box((1.24, 0.74, 0.68), (-0.11, -0.02, 0.74), "yellow", uv=1)
    box((1.31, 0.79, 0.04), (-0.11, -0.02, 1.10), "gunmetal")
    box((0.84, 0.48, 0.46), (-0.11, -0.02, 1.35), "yellow", uv=1, taper=(1.47, 1.6))
    box((1.27, 0.80, 0.04), (-0.11, -0.02, 1.58), "gunmetal")
    box((1.18, 0.72, 0.01), (-0.11, -0.02, 1.602), "bore")
    box((0.58, 0.02, 0.22), (-0.26, 0.36, 0.575), "bore")
    box((0.66, 0.22, 0.02), (-0.26, 0.42, 0.45), "worn", rot("X", -16))
    cyl((0.56, -0.02, 0.84), (0.66, -0.02, 0.84), 0.235, "rust", sides=12)
    box((0.24, 0.34, 0.2), (0.56, 0.06, 0.5), "olive")


def sentry():
    """Defensa del puesto: base de hormigon armado, cupula de chapa y una corona de seis bocas. Tira para cualquier lado sin girar."""
    flat("bore", (0.012, 0.011, 0.010), 0.95)
    lathe([(0, 0), (0.46, 0), (0.47, 0.05), (0.40, 0.12), (0.36, 0.44), (0.40, 0.50), (0.40, 0.56), (0, 0.56)], "stone", sides=20, uv=1.4)
    for k in range(6):
        a = k / 6 * 2 * math.pi
        d = Vector((math.sin(a), math.cos(a), 0))
        bolt(d * 0.43 + Vector((0, 0, 0.085)), (d + Z).normalized(), 0.028, "rust")
        cyl(d * 0.375 + Vector((0, 0, 0.12)), d * 0.375 + Vector((0, 0, 0.5)), 0.018, "rust", sides=6)
    lathe([(0.30, 0.56), (0.30, 0.66), (0.42, 0.70), (0.44, 0.78), (0.44, 1.04), (0.41, 1.08), (0.41, 1.10)], "olive", sides=24, uv=1.6)
    lathe([(0.405, 1.10), (0.405, 1.27), (0, 1.27)], "bore", sides=24)
    lathe([(0.41, 1.27), (0.45, 1.27), (0.455, 1.31), (0.36, 1.42), (0.18, 1.48), (0, 1.50)], "olive", sides=24, uv=1.6)
    for k in range(6):
        a = (k + 0.5) / 6 * 2 * math.pi
        d = Vector((math.sin(a), math.cos(a), 0))
        box((0.05, 0.05, 0.20), d * 0.415 + Vector((0, 0, 1.185)), "gunmetal", rot("Z", -math.degrees(a)), 0.005)
    for k in range(6):
        a = k / 6 * 2 * math.pi
        d = Vector((math.sin(a), math.cos(a), 0))
        pipe(d * 0.30 + Vector((0, 0, 1.18)), d * 0.49 + Vector((0, 0, 1.18)), 0.030, 0.015, "gunmetal", sides=10)
        lathe([(0.042, 0), (0.042, 0.05)], "worn", d * 0.40 + Vector((0, 0, 1.18)), d.to_track_quat("Z", "Y").to_matrix(), 10)
        for z in (0.80, 1.02):
            bolt(d * 0.44 + Vector((0, 0, z)), d, 0.014, "worn")
    # Caja de balas y la luz: roja cuando esta tirando.
    box((0.24, 0.16, 0.20), (0.0, -0.40, 0.88), "yellow", bevel=0.008)
    flat("light", (0.35, 0.03, 0.02), 0.3)
    lathe([(0.055, 0), (0.055, 0.02), (0.042, 0.025)], "worn", (0, 0.43, 0.91), rot("X", -90), 12)
    lathe([(0.042, 0.012), (0.036, 0.035), (0, 0.045)], "light", (0, 0.43, 0.91), rot("X", -90), 12)


def pit_engine():
    """Motor diesel de la cantera: bloque con aletas, radiador, volante, escape alto y el tanque donde entra el bidon."""
    flat("bore", (0.012, 0.011, 0.010), 0.95)
    for y in (-0.34, 0.34):
        box((1.96, 0.12, 0.14), (0, y, 0.07), "gunmetal", bevel=0.01, uv=1.5)
    for x in (-0.8, 0.0, 0.8):
        box((0.12, 0.80, 0.10), (x, 0, 0.13), "gunmetal", bevel=0.008)
    # Bloque y tapa de cilindros.
    box((0.92, 0.46, 0.46), (0.02, 0, 0.42), "olive", bevel=0.018, uv=1.4)
    box((0.86, 0.34, 0.16), (0.02, 0, 0.72), "olive", bevel=0.02, uv=1.4)
    for k in range(4):
        x = -0.30 + k * 0.215
        cyl((x, 0, 0.78), (x, 0, 0.86), 0.075, "worn", sides=14, bevel=0.008)
        bolt((x, 0, 0.86), Z, 0.028, "rust")
        for q in range(4):
            box((0.17, 0.50, 0.014), (x, 0, 0.30 + q * 0.075), "gunmetal", bevel=0.003)
        cyl((x, 0.17, 0.72), (x, 0.31, 0.66), 0.034, "rust", sides=10)
    tube(smooth_path([(-0.36, 0.33, 0.64), (0.10, 0.33, 0.64), (0.40, 0.32, 0.66), (0.47, 0.26, 0.84), (0.47, 0.24, 1.10)], 5), 0.045, "rust", 10)
    # Silenciador y salida: de aca sale el humo.
    lathe([(0.03, 0), (0.09, 0.02), (0.095, 0.05), (0.095, 0.30), (0.09, 0.33), (0.045, 0.35)], "rust", (0.47, 0.24, 1.02), sides=16)
    pipe((0.47, 0.24, 1.35), (0.47, 0.24, 1.50), 0.045, 0.036, "rust", sides=12, depth=0.06)
    # Radiador y ventilador, a la derecha.
    box((0.11, 0.70, 0.72), (0.80, 0, 0.52), "gunmetal", bevel=0.012, uv=1.5)
    box((0.02, 0.58, 0.56), (0.862, 0, 0.52), "bore")
    for k in range(9):
        box((0.012, 0.58, 0.012), (0.874, 0, 0.27 + k * 0.0625), "worn")
    cyl((0.74, 0, 0.90), (0.86, 0, 0.90), 0.05, "worn", sides=12, bevel=0.006)
    tube(smooth_path([(0.76, 0.1, 0.84), (0.62, 0.12, 0.90), (0.48, 0.05, 0.82)], 5), 0.028, "burnt", 8)
    # Volante con correa, a la izquierda.
    lathe([(0.0, 0), (0.06, 0), (0.06, 0.02), (0.25, 0.025), (0.26, 0.0), (0.31, 0.0), (0.315, 0.09), (0.26, 0.095), (0.25, 0.055), (0.06, 0.06), (0.05, 0.11), (0, 0.11)], "rust", (-0.60, 0, 0.45), rot("Y", 90), 26, 2)
    for k in range(5):
        a = k / 5 * 2 * math.pi
        box((0.05, 0.045, 0.20), (-0.545, math.sin(a) * 0.16, 0.45 + math.cos(a) * 0.16), "rust", rot("X", -math.degrees(a)), 0.006)
    cyl((-0.50, 0, 0.45), (-0.70, 0, 0.45), 0.035, "worn", sides=12)
    # Tanque: el frente es donde se mete el bidon.
    lathe([(0, 0), (0.17, 0.01), (0.19, 0.04), (0.19, 0.62), (0.17, 0.65), (0, 0.66)], "yellow", (-0.98, 0.10, 0.98), rot("Y", 90), 22, 1.6)
    for x in (-0.86, -0.46):
        box((0.04, 0.38, 0.05), (x, 0.10, 0.80), "gunmetal", bevel=0.004)
        for y in (-0.06, 0.26):
            box((0.045, 0.045, 0.66), (x, y, 0.48), "gunmetal", bevel=0.004)
    lathe([(0.055, 0), (0.055, 0.05), (0.075, 0.05), (0.075, 0.09), (0.05, 0.10), (0, 0.10)], "brass", (-0.66, 0.13, 1.155), rot("X", -14), 14)
    tube(smooth_path([(-0.40, 0.10, 0.86), (-0.32, 0.22, 0.80), (-0.30, 0.26, 0.60)], 5), 0.012, "copper", 6)
    # Tablero.
    box((0.30, 0.06, 0.34), (0.16, 0.39, 0.98), "gunmetal", rot("X", 8), 0.008)
    for x in (0.05, 0.27):
        box((0.035, 0.035, 0.42), (x, 0.36, 0.62), "gunmetal")
    flat("light", (0.35, 0.03, 0.02), 0.3)
    flat("go", (0.04, 0.22, 0.07), 0.4)
    flat("dial", (0.38, 0.36, 0.30), 0.5)
    for x, z, r, mat in ((0.09, 0.90, 0.024, "light"), (0.23, 0.90, 0.024, "go"), (0.09, 1.04, 0.045, "dial"), (0.23, 1.04, 0.045, "dial")):
        lathe([(r * 1.3, 0), (r * 1.3, 0.008), (r * 1.05, 0.012)], "worn", (x, 0.418 - (z - 0.98) * 0.14, z), rot("X", -82), 12)
        lathe([(r * 1.05, 0.006), (r * 0.9, 0.018 if mat != "dial" else 0.009), (0, 0.02 if mat != "dial" else 0.009)], mat, (x, 0.418 - (z - 0.98) * 0.14, z), rot("X", -82), 12)


def pit_hopper():
    """Tolva donde cae lo que muele la cantera: batea de chapa en patas con mineral adentro y una boca al frente."""
    flat("bore", (0.012, 0.011, 0.010), 0.95)
    for x in (-0.86, 0.86):
        for y in (-0.62, 0.62):
            box((0.12, 0.12, 0.72), (x, y, 0.36), "gunmetal", bevel=0.008)
            box((0.22, 0.22, 0.025), (x, y, 0.0125), "worn", bevel=0.004)
        box((0.07, 1.24, 0.09), (x, 0, 0.18), "gunmetal", bevel=0.006)
    # Paredes inclinadas, cada una de dos caras.
    h0, h1, z0, z1 = Vector((0.52, 0.34)), Vector((0.95, 0.76)), 0.36, 1.22
    for nx, ny in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        b = Builder()
        t = Vector((-ny, nx))
        n = Vector((nx, ny, -0.45)).normalized()
        for inset, sgn in ((0, 1), (0.03, -1)):
            pts = [Vector((nx * (h.x - inset) + t.x * q * (h.x - inset), ny * (h.y - inset) + t.y * q * (h.y - inset), z)) for h, q, z in ((h0, -1, z0), (h0, 1, z0), (h1, 1, z1), (h1, -1, z1))]
            ids = [b.vert(p, ((p.x if nx == 0 else p.y) * 0.9, p.z * 0.9), n * sgn) for p in pts]
            b.face(ids if sgn > 0 else ids[::-1], 0)
        from_builder(b, ["yellow"], 30)
        ln = (h1.x if nx == 0 else h1.y) * 2 + 0.08
        box((0.08, ln, 0.08) if nx else (ln, 0.08, 0.08), (nx * h1.x, ny * h1.y, z1), "gunmetal", bevel=0.008)
        for k in (-0.55, 0.0, 0.55):
            a = Vector((nx * (h0.x + 0.03) + t.x * k * h0.x, ny * (h0.y + 0.03) + t.y * k * h0.y, z0))
            c = Vector((nx * (h1.x + 0.03) + t.x * k * h1.x, ny * (h1.y + 0.03) + t.y * k * h1.y, z1 - 0.04))
            cyl(a, c, 0.025, "gunmetal", sides=6)
    box((1.04, 0.68, 0.03), (0, 0, z0), "worn")
    # Mineral: un monton desparejo y piedras sueltas.
    b = Builder()
    rows = []
    for i in range(13):
        row = []
        for k in range(11):
            x, y = -0.84 + i * 0.14, -0.66 + k * 0.132
            high = 0.98 + 0.20 * max(0.0, 1 - (x / 0.9) ** 2 - (y / 0.75) ** 2) + 0.05 * noise.noise(Vector((x * 5, y * 5, 2)))
            row.append(b.vert(Vector((x, y, high)), (x * 1.5, y * 1.5), Vector((0, 0, 1))))
        rows.append(row)
    for i in range(12):
        for k in range(10):
            b.face([rows[i][k], rows[i + 1][k], rows[i + 1][k + 1], rows[i][k + 1]], 0)
    from_builder(b, ["stone"], 20)
    for k in range(26):
        x, y = rng.uniform(-0.7, 0.7), rng.uniform(-0.52, 0.52)
        z = 1.0 + 0.20 * max(0.0, 1 - (x / 0.9) ** 2 - (y / 0.75) ** 2)
        q = rng.uniform(0.07, 0.17)
        box((q * 1.2, q, q * 0.8), (x, y, z), ("stone", "stone", "rust", "sulfur")[k % 4], rot("Z", rng.uniform(0, 180)) @ rot("X", rng.uniform(-40, 40)), q * 0.16, 2.5, q * 0.14)
    # Boca con compuerta y palanca, al frente.
    box((0.62, 0.05, 0.36), (0, 0.45, 0.58), "gunmetal", rot("X", 24), 0.008)
    box((0.46, 0.04, 0.24), (0, 0.485, 0.57), "worn", rot("X", 24), 0.006)
    cyl((0.36, 0.52, 0.62), (0.52, 0.72, 0.94), 0.02, "worn", sides=8)
    cyl((0.49, 0.68, 0.88), (0.54, 0.745, 0.985), 0.03, "rust", sides=10, bevel=0.006)


def parcel():
    """Paquete de un encargo: caja de lona atada con soga, con su etiqueta."""
    box((0.54, 0.38, 0.32), (0, 0, 0.165), "sack", bevel=0.035, uv=2.2, jitter=0.012)
    for x in (-0.13, 0.13):
        tube([(x, -0.205, 0.02), (x, -0.21, 0.31), (x, -0.17, 0.345), (x, 0.17, 0.345), (x, 0.21, 0.31), (x, 0.205, 0.02)], 0.012, "string", 6)
    tube([(-0.285, 0, 0.02), (-0.29, 0, 0.31), (-0.25, 0, 0.35), (0.25, 0, 0.35), (0.29, 0, 0.31), (0.285, 0, 0.02)], 0.012, "string", 6)
    for q in (-1, 1):
        tube(smooth_path([(0.13, 0, 0.352), (0.13 + q * 0.05, 0.045, 0.385), (0.13 + q * 0.085, 0.01, 0.372), (0.13, 0, 0.355)], 5), 0.009, "string", 5)
    flat("tag", (0.72, 0.64, 0.44), 0.8)
    box((0.12, 0.008, 0.085), (-0.05, 0.204, 0.20), "tag", rot("Y", 7), 0.002)
    for k in range(3):
        box((0.08 - 0.015 * k, 0.004, 0.007), (-0.055, 0.2095, 0.222 - k * 0.02), "burnt", rot("Y", 7))
    box((0.09, 0.012, 0.09), (0.17, 0.200, 0.10), "rust", rot("Y", -5), 0.003)


def fuel_can():
    """Bidon de veinte litros: cuerpo con nervios en cruz, tres manijas y pico."""
    box((0.34, 0.16, 0.40), (0, 0, 0.21), "yellow", bevel=0.03, uv=2.4)
    for q in (-1, 1):
        for s in (-1, 1):
            box((0.028, 0.018, 0.40), (0, q * 0.079, 0.21), "yellow", rot("Y", s * 38), 0.006)
        box((0.29, 0.012, 0.022), (0, q * 0.079, 0.365), "yellow", bevel=0.004)
        box((0.29, 0.012, 0.022), (0, q * 0.079, 0.055), "yellow", bevel=0.004)
    box((0.35, 0.018, 0.40), (0, 0, 0.21), "yellow", bevel=0.005)
    for y in (-0.052, 0.0, 0.052):
        tube(smooth_path([(-0.10, y, 0.405), (-0.085, y, 0.465), (0.045, y, 0.465), (0.06, y, 0.405)], 4), 0.010, "gunmetal", 7)
    cyl((0.115, 0, 0.395), (0.145, 0, 0.455), 0.034, "worn", sides=14, bevel=0.004)
    cyl((0.143, 0, 0.452), (0.152, 0, 0.472), 0.040, "gunmetal", sides=14, bevel=0.004)
    box((0.05, 0.016, 0.012), (0.115, 0, 0.478), "gunmetal", rot("Y", 25), 0.002)


kit.setup(SRC, OUT, NAME)
reset()
made = globals()[NAME]()
limits = [int(n) for n in LIMITS.split(",")]
if made:
    kit.lidded(*made[:3], limits, *made[3:])
else:
    obj = join_all()
    if NAME in ("explosive_charge", "recycler"):
        # Lo que sobresale para un lado cuenta en su caja: el origen va al centro de todo.
        lo, hi = kit.bounds(obj)
        place(obj, (-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z))
    if NAME != "code_lock":
        for v in obj.data.vertices:
            v.co.z = max(0.0, v.co.z)
    own = globals().get(f"{NAME}_far")
    levels(obj, limits[:2] if own else limits)
    if own:
        kit.far(own, limits[2])
    print("TRIS", NAME, triangles(obj), [[round(c, 3) for c in p] for p in kit.bounds(obj)])
export(os.path.join(OUT, f"{NAME}.glb"), colors=False)
