"""Lo de los eventos: la caja del avion, su paracaidas, el avion, la caja con traba y la señal de humo.

Mismos ejes que `placeables.py`: origen en el centro de la base y frente = +Y de Blender = -Z en el juego. El avion vuela
hacia su frente y tiene el origen en el medio del ala."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
import kit
from common import Builder, cli, export, join_all, reset, triangles
from kit import X, Y, Z, bolt, box, cyl, flat, from_builder, lathe, levels, loft, place, prism, rot, smooth_path, tube

SRC, OUT, NAME, LIMITS = cli()


def sides():
    for k in range(4):
        yield rot("Z", 90 * k)


def supply_drop():
    """Cajon de chapa sobre un palet, cinchado, con argollas para el paracaidas y una baliza."""
    for x in (-0.62, 0, 0.62):
        box((0.12, 1.5, 0.1), (x, 0, 0.05), "planks", bevel=0.006, uv=1.4)
    for y in (-0.62, -0.31, 0, 0.31, 0.62):
        box((1.54, 0.2, 0.03), (0, y, 0.115), "planks", bevel=0.004, uv=1.4, jitter=0.002)
    box((1.36, 1.36, 0.94), (0, 0, 0.6), "olive", bevel=0.02, uv=0.9)
    # Nervios de la chapa y cantoneras.
    for turn in sides():
        for x in (-0.44, -0.15, 0.15, 0.44):
            box((0.07, 0.03, 0.82), turn @ Vector((x, 0.69, 0.6)), "olive", turn, 0.008, 1.2)
        box((0.09, 0.09, 1.0), turn @ Vector((0.67, 0.67, 0.62)), "gunmetal", turn, 0.01, 2)
        for z in (0.16, 1.05):
            box((1.36, 0.06, 0.06), turn @ Vector((0, 0.685, z)), "gunmetal", turn, 0.008, 2)
        for z in (0.24, 0.62, 0.98):
            bolt(turn @ Vector((0.67, 0.72, z)), turn @ Y, 0.014, "worn")
        # Franja que se ve de lejos.
        box((1.2, 0.012, 0.15), turn @ Vector((0, 0.708, 0.88)), "orange", turn, 0.003, 1.2)
        # Argolla donde agarran las cuerdas.
        ring = [turn @ Vector((0.6 + 0.045 * math.cos(a), 0.6, 1.14 + 0.055 * math.sin(a))) for a in [k * math.pi / 5 for k in range(11)]]
        tube(ring, 0.011, "worn", 6)
    box((1.42, 1.42, 0.05), (0, 0, 1.09), "gunmetal", bevel=0.01, uv=1.4)
    box((1.1, 1.1, 0.03), (0, 0, 1.125), "olive", bevel=0.01, uv=1.2)
    # Cinchas.
    for turn in (rot("Z", 0), rot("Z", 90)):
        path = [(0.3, 0.73, 0.1), (0.3, 0.735, 1.1), (0.3, 0.6, 1.15), (0.3, -0.6, 1.15), (0.3, -0.735, 1.1), (0.3, -0.73, 0.1)]
        for s in (1, -1):
            for p, q in zip(path, path[1:]):
                a, b = Vector((p[0] * s, p[1], p[2])), Vector((q[0] * s, q[1], q[2]))
                d = b - a
                box((0.055, 0.012, d.length + 0.01), turn @ ((a + b) / 2), "hide", turn @ d.to_track_quat("Z", "Y").to_matrix() @ rot("Z", 90 if abs(d.y) > abs(d.z) else 0), 0.002, 4)
    # Baliza.
    lathe([(0.09, 0), (0.09, 0.03), (0.06, 0.045)], "gunmetal", (0, 0, 1.14), None, 14)
    flat("light", (0.35, 0.03, 0.02), 0.3)
    lathe([(0.055, 0.04), (0.055, 0.1), (0.035, 0.13), (0, 0.135)], "light", (0, 0, 1.14), None, 14)


def supply_drop_far():
    box((1.5, 1.5, 0.13), (0, 0, 0.065), "planks", uv=1.4)
    box((1.4, 1.4, 0.98), (0, 0, 0.62), "olive", uv=0.9)
    box((1.43, 1.43, 0.15), (0, 0, 0.88), "orange", uv=1.2)
    box((1.42, 1.42, 0.06), (0, 0, 1.12), "gunmetal", uv=1.4)
    flat("light", (0.35, 0.03, 0.02), 0.3)
    box((0.1, 0.1, 0.12), (0, 0, 1.21), "light")


def locked_crate():
    """Cofre blindado con patas, zunchos y una consola al frente: pantalla, teclas, luz y antena."""
    for x in (-0.72, 0.72):
        box((0.16, 0.9, 0.1), (x, 0, 0.05), "gunmetal", bevel=0.01, uv=2)
    box((1.7, 0.86, 0.62), (0, 0, 0.41), "gunmetal", bevel=0.035, uv=1.1)
    # Tapa con chaflan.
    prism([(-0.45, 0.72), (0.45, 0.72), (0.45, 0.88), (0.3, 1.0), (-0.3, 1.0), (-0.45, 0.88)], 1.72, "gunmetal", bevel=0.012, uv=1.1)
    box((1.66, 0.8, 0.025), (0, 0, 0.722), "burnt", uv=2)
    # Zunchos de acero, con bulones.
    for x in (-0.62, 0.62):
        prism([(-0.475, 0.1), (-0.475, 0.89), (-0.31, 1.025), (0.31, 1.025), (0.475, 0.89), (0.475, 0.1), (0.44, 0.1), (0.44, 0.87), (0.29, 0.99), (-0.29, 0.99), (-0.44, 0.87), (-0.44, 0.1)], 0.13, "worn", (x, 0, 0), None, 0.004, 2)
        for y, n in ((0.478, Y), (-0.478, -Y)):
            for z in (0.2, 0.42, 0.62, 0.82):
                bolt((x, y, z), n, 0.016, "rust")
    # Franjas de peligro en los costados.
    for s in (1, -1):
        for k in range(5):
            box((0.012, 0.09, 0.4), (s * 0.853, -0.3 + 0.15 * k, 0.41), "yellow", rot("X", 28), 0.002, 2)
        tube(smooth_path([(s * 0.86, -0.16, 0.6), (s * 0.93, -0.13, 0.56), (s * 0.93, 0.13, 0.56), (s * 0.86, 0.16, 0.6)], 4), 0.016, "worn", 8)
    # Consola.
    box((0.56, 0.07, 0.44), (0, 0.465, 0.5), "olive", bevel=0.012, uv=1.6)
    flat("screen", (0.05, 0.075, 0.055), 0.25)
    flat("light", (0.35, 0.03, 0.02), 0.3)
    flat("key", (0.20, 0.195, 0.17), 0.7)
    box((0.36, 0.012, 0.15), (-0.06, 0.502, 0.615), "worn", bevel=0.004, uv=3)
    box((0.32, 0.012, 0.115), (-0.06, 0.508, 0.615), "screen", bevel=0.003)
    lathe([(0.03, 0), (0.03, 0.02), (0.018, 0.034), (0, 0.037)], "light", (0.19, 0.5, 0.615), rot("X", -90), 12)
    for r in range(3):
        for c in range(6):
            box((0.048, 0.02, 0.04), (-0.175 + 0.07 * c, 0.504, 0.475 - 0.06 * r), "key", bevel=0.004)
    tube(smooth_path([(0.26, 0.48, 0.36), (0.36, 0.5, 0.26), (0.5, 0.47, 0.3), (0.56, 0.44, 0.45)], 5), 0.014, "burnt", 7)
    # Antena.
    cyl((-0.42, -0.2, 0.99), (-0.42, -0.2, 1.05), 0.03, "worn", sides=10, bevel=0.004)
    cyl((-0.42, -0.2, 1.04), (-0.42, -0.2, 1.42), 0.006, "burnt", sides=6)


def locked_crate_far():
    box((1.7, 0.88, 0.7), (0, 0, 0.4), "gunmetal", uv=1.1)
    box((1.7, 0.7, 0.26), (0, 0, 0.87), "gunmetal", uv=1.1)
    for x in (-0.62, 0.62):
        box((0.13, 0.95, 0.93), (x, 0, 0.555), "worn", uv=2)
    box((0.56, 0.08, 0.44), (0, 0.46, 0.5), "olive", uv=1.6)
    flat("screen", (0.05, 0.075, 0.055), 0.25)
    flat("light", (0.35, 0.03, 0.02), 0.3)
    box((0.32, 0.02, 0.115), (-0.06, 0.505, 0.615), "screen")
    box((0.05, 0.02, 0.05), (0.19, 0.505, 0.615), "light")
    for s in (1, -1):
        box((0.02, 0.5, 0.3), (s * 0.853, 0, 0.41), "yellow", uv=2)


def signal_smoke():
    """Bote de humo acostado: cuerpo pintado, tapa con palanca y argolla. Agarrado, el eje va a lo largo de X."""
    turn = rot("Y", 90)
    lathe([(0, -0.115), (0.05, -0.115), (0.056, -0.108), (0.056, 0.07), (0.05, 0.078), (0.05, 0.084)], "olive", (0, 0, 0.056), turn, 18, 5)
    lathe([(0.0572, -0.07), (0.0572, -0.03)], "orange", (0, 0, 0.056), turn, 18, 5)
    lathe([(0.0572, 0.01), (0.0572, 0.03)], "orange", (0, 0, 0.056), turn, 18, 5)
    lathe([(0.05, 0.082), (0.03, 0.092), (0.018, 0.094), (0.018, 0.112), (0, 0.112)], "worn", (0, 0, 0.056), turn, 14, 6)
    box((0.13, 0.02, 0.004), (0.045, 0, 0.118), "worn", rot("Y", 6), 0.001, 6)
    tube([(0.1 + 0.018 * math.cos(a), 0.026 + 0.004 * math.sin(a), 0.066 + 0.018 * math.sin(a)) for a in [k * math.pi / 6 for k in range(13)]], 0.0022, "worn", 5)


GORES, RADIUS, DOME, HANG = 16, 8.2, 4.6, 11.5


def canopy_point(a, t):
    """`t` va de la punta (0) al borde (1). Cada gajo se infla entre dos cuerdas."""
    gore = abs(math.sin(a * GORES / 2))
    r = RADIUS * math.sin(t * math.pi * 0.56) / math.sin(math.pi * 0.56) * (0.93 + 0.07 * gore)
    z = HANG + DOME * math.cos(t * math.pi * 0.56) - 0.34 * (1 - gore) * t
    return Vector((r * math.cos(a), r * math.sin(a), z))


def canopy(steps, rings, inside):
    """Los gajos, alternados; con cara de adentro, que es la que se ve desde abajo."""
    for tone in (0, 1):
        for face in ((1, -1) if inside else (1,)):
            b = Builder()
            for g in range(GORES):
                if g % 2 != tone:
                    continue
                rows = []
                for j in range(rings + 1):
                    # Un agujero chico en la punta, por donde sale el aire.
                    t = 0.05 + 0.95 * j / rings
                    row = []
                    for i in range(steps + 1):
                        a = (g + i / steps) * 2 * math.pi / GORES
                        p = canopy_point(a, t)
                        n = (p - Vector((0, 0, HANG - 1.2))).normalized()
                        row.append(b.vert(p - n * (0.02 if face < 0 else 0), (a * RADIUS * 0.35 * max(t, 0.2), t * 2.6), n * face))
                    rows.append(row if face > 0 else row[::-1])
                b.grid(rows, 0)
            obj = from_builder(b, ["orange_cloth" if tone else "white_cloth"], 80)
            obj.data.update()


def lines(count, r, sides_):
    for k in range(count):
        a = k * 2 * math.pi / count
        corner = Vector((0.6 * (1 if math.cos(a) >= 0 else -1), 0.6 * (1 if math.sin(a) >= 0 else -1), 1.15))
        knot = Vector((corner.x * 0.5, corner.y * 0.5, 2.6))
        tube([canopy_point(a, 1.0), knot], r, "string", sides_)
    for x in (-1, 1):
        for y in (-1, 1):
            tube([(0.3 * x, 0.3 * y, 2.6), (0.6 * x, 0.6 * y, 1.15)], r * 2.2, "string", max(sides_, 4))


def parachute():
    canopy(5, 9, True)
    lines(GORES, 0.026, 4)


def parachute_far():
    canopy(1, 4, True)
    lines(4, 0.08, 3)


def wing(root, tip, y0, y1, span, z0, z1, thick, mat, side):
    """Media ala: de la raiz a la punta, con perfil."""
    b = Builder()
    prof = [(0.5, 0.0), (0.38, 0.42), (0.12, 0.55), (-0.2, 0.38), (-0.5, 0.0), (-0.2, -0.22), (0.12, -0.32), (0.38, -0.26)]
    rows = []
    for j in range(7):
        t = j / 6
        chord = root + (tip - root) * t
        row = []
        for y, z in prof + prof[:1]:
            p = Vector((side * span * t, y0 + (y1 - y0) * t + y * chord, z0 + (z1 - z0) * t + z * thick * chord))
            row.append(b.vert(p, (span * t * 0.35, y * chord * 0.35 + z * 0.1), Vector((0, y * 0.2, 1 if z >= 0 else -1))))
        rows.append(row)
    b.grid(rows if side > 0 else [r[::-1] for r in rows], 0)
    obj = from_builder(b, [mat], 30)
    kit.only(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    # Punta cerrada.
    box((0.12, tip * 0.8, thick * tip * 0.7), (side * span, y1, z1), mat, bevel=0.03, uv=0.4)
    return obj


def plane():
    """Bimotor de carga de ala alta, con rampa atras y doble deriva. Dibujo propio: no copia ninguno que exista."""
    hull, dark = "hull", "gunmetal"
    body = [(9.4, -0.55, 0.12, 0.12), (8.9, -0.5, 0.7, 0.62), (8.0, -0.35, 1.18, 1.05), (6.6, -0.1, 1.45, 1.42), (4.0, 0.0, 1.55, 1.62), (-2.5, 0.0, 1.55, 1.62),
            (-5.0, 0.35, 1.32, 1.25), (-7.6, 0.85, 0.85, 0.72), (-9.6, 1.15, 0.42, 0.34), (-10.2, 1.2, 0.1, 0.1)]
    loft([((0, y, z - 1.55), w, h) for y, z, w, h in body], hull, 22, 3.0, 0.35, 1.2, 0, 40)
    # Vidrios de la cabina.
    flat("glass_dark", (0.03, 0.045, 0.055), 0.15)
    for x, turn in ((-0.52, 14), (0, 0), (0.52, -14)):
        box((0.5, 0.05, 0.5), (x, 8.22 - abs(x) * 0.42, -0.98 - abs(x) * 0.1), "glass_dark", rot("Z", -turn) @ rot("X", 52), 0.02)
    for s in (1, -1):
        box((0.05, 0.8, 0.4), (s * 1.2, 7.3, -1.12), "glass_dark", rot("Z", s * 16) @ rot("Y", -s * 20), 0.02)
        for k in range(4):
            box((0.04, 0.34, 0.3), (s * 1.56, 3.4 - 1.5 * k, -1.15), "glass_dark", None, 0.02)
        wing(3.0, 1.55, 0.6, 0.35, 13.2, 0.12, 0.42, 0.17, hull, s)
        # Motores y tren.
        loft([((s * 4.3, y, 0.0), w, h) for y, w, h in ((3.25, 0.28, 0.28), (3.0, 0.5, 0.52), (2.2, 0.58, 0.62), (0.3, 0.52, 0.55), (-1.1, 0.2, 0.22))], dark, 14, 2.2, 0.6, 0.8, 0, 40)
        lathe([(0.3, 0), (0.26, 0.22), (0.14, 0.42), (0, 0.5)], "worn", (s * 4.3, 3.2, 0.0), rot("X", -90), 12, 2)
        loft([((s * 1.6, y, -2.75), w, h) for y, w, h in ((2.4, 0.1, 0.1), (1.6, 0.42, 0.4), (-1.2, 0.42, 0.42), (-2.6, 0.1, 0.1))], hull, 12, 2.6, 0.5, 0.6, 0, 45)
        for y in (0.9, -0.5):
            cyl((s * 1.42, y, -3.08), (s * 1.8, y, -3.08), 0.38, "burnt", sides=14, bevel=0.05, uv=1.5)
        # Cola.
        wing(1.9, 1.3, -9.0, -9.3, 3.6, -0.2, -0.05, 0.12, hull, s)
        prism([(-10.0, -0.5), (-8.1, -0.5), (-8.5, 2.0), (-10.0, 2.1), (-10.3, 1.7)], 0.16, hull, (s * 3.6, 0, 0), None, 0.04, 0.4)
        prism([(-10.05, 0.4), (-8.32, 0.4), (-8.42, 1.1), (-10.12, 1.1)], 0.175, "orange", (s * 3.6, 0, 0), None, 0.02, 0.6)
    cyl((-0.16, 7.2, -3.12), (0.16, 7.2, -3.12), 0.3, "burnt", sides=14, bevel=0.05, uv=1.5)
    cyl((0, 7.2, -3.1), (0, 7.1, -2.4), 0.07, "worn", sides=8)
    # Rampa abierta: por ahi sale la caja.
    box((1.9, 2.4, 0.1), (0, -4.7, -2.75), dark, rot("X", 16), 0.02, 0.6)
    box((1.8, 0.9, 1.4), (0, -4.2, -1.75), "burnt", rot("X", -28), 0.02, 0.6)
    box((0.5, 0.05, 0.05), (0, 5.4, 0.12), "worn", bevel=0.01)
    cyl((0.0, 4.2, 0.05), (0.0, 3.9, 0.75), 0.025, "worn", sides=6)


def plane_far():
    hull = "hull"
    loft([((0, y, z - 1.55), w, h) for y, z, w, h in ((9.4, -0.55, 0.2, 0.2), (7.6, -0.3, 1.25, 1.15), (4.0, 0, 1.55, 1.62), (-2.5, 0, 1.55, 1.62), (-7.6, 0.85, 0.85, 0.72), (-10.2, 1.2, 0.1, 0.1))], hull, 8, 2.6, 0.35, 1, 0, 60)
    for s in (1, -1):
        box((13.2, 2.2, 0.3), (s * 6.6, 0.45, 0.27), hull, rot("Y", -s * 1.3), uv=0.35)
        box((1.0, 4.2, 1.1), (s * 4.3, 1.2, 0), "gunmetal", uv=0.5)
        box((3.6, 1.5, 0.16), (s * 1.8, -9.1, -0.12), hull, uv=0.4)
        box((0.16, 1.8, 2.5), (s * 3.6, -9.2, 0.75), hull, uv=0.4)
        box((0.18, 1.7, 0.7), (s * 3.6, -9.2, 0.75), "orange", uv=0.6)


kit.setup(SRC, OUT, NAME)
reset()
globals()[NAME]()
obj = join_all()
if NAME in ("supply_drop", "locked_crate", "signal_smoke"):
    for v in obj.data.vertices:
        v.co.z = max(0.0, v.co.z)
limits = [int(n) for n in LIMITS.split(",")]
own = globals().get(f"{NAME}_far")
levels(obj, limits[:2] if own else limits)
if own:
    kit.far(own, limits[2])
print("TRIS", NAME, triangles(obj), [[round(c, 3) for c in p] for p in kit.bounds(obj)])
export(os.path.join(OUT, f"{NAME}.glb"), colors=False)
