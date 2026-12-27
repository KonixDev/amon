"""Lo de las salas cerradas: lector, puerta, tablero, interruptor, boton, luz, tarjetas, fusible y las dos cajas.

Mismos ejes que placeables.py: origen en el centro de la base, frente = +Y de Blender = -Z en el juego. Lo de pared apoya el
dorso en y = -fondo / 2; la puerta tiene el origen en la bisagra y la hoja hacia +X. `NAME` puede terminar en un color.

El juego maneja por el nombre lo liso que cambia: `stop` alumbra apagado, `go` prendido, y lo que empieza con `on_` u `off_`
solo existe en ese estado.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
import kit
from common import cli, export, join_all, reset, triangles
from kit import bolt, box, cyl, flat, lathe, levels, place, prism, rings, rot, smooth_path, tube

SRC, OUT, NAME, LIMITS = cli()
COLORS = ("green", "blue", "red")
FRONT = rot("X", -90)  # el eje de un torno, hacia el frente
PLASTIC = {"green": (0.045, 0.30, 0.085), "blue": (0.030, 0.13, 0.42), "red": (0.46, 0.030, 0.022)}


def paints():
    """Lisos compartidos."""
    flat("stop", (0.42, 0.028, 0.018), 0.3)
    flat("go", (0.035, 0.26, 0.075), 0.32)
    flat("bore", (0.012, 0.011, 0.010), 0.95)
    flat("mark", (0.42, 0.40, 0.33), 0.75)
    flat("cable", (0.022, 0.020, 0.018), 0.8)
    flat("rope", (0.20, 0.155, 0.09), 0.95)
    flat("hazard", (0.46, 0.25, 0.014), 0.65)


def lamp(at, r, mat, sides=16, deep=0.6):
    """Lente abombada con su aro, mirando al frente."""
    lathe([(r * 1.32, 0), (r * 1.32, r * 0.22), (r * 1.18, r * 0.34), (r * 1.02, r * 0.34)], "worn", at, FRONT, sides)
    lathe([(r * 1.02, r * 0.1)] + [(r * math.cos(a), r * 0.1 + r * deep * math.sin(a)) for a in (0.0, 0.45, 0.9, 1.25)] + [(0, r * (0.1 + deep))], mat, at, FRONT, sides, angle=60)


def screws(xs, zs, y, r=0.006, mat="worn"):
    for x in xs:
        for z in zs:
            bolt((x, y, z), (0, 1, 0), r, mat)


def chevron(x, y, z, w, thick, mat, up=1, turn=None):
    """Punta de flecha dibujada con dos barras."""
    for s in (-1, 1):
        t = rot("Y", s * 45 * up)
        c = Vector((s * w * 0.25, 0, 0))
        if turn:
            c, t = turn @ c, turn @ t
        box((w * 0.62, 0.0022, thick), (x + c.x, y, z + c.z), mat, t)


# --- Pared -------------------------------------------------------------------------------------------------------------
def card_reader(color):
    """Caja con visera, ranura vertical para pasar la tarjeta, franja del color y dos luces grandes."""
    paint = f"paint_{color}"
    box((0.22, 0.012, 0.34), (0, -0.044, 0.17), "worn", bevel=0.004, uv=4)
    prism([(-0.040, 0.012), (0.022, 0.012), (0.034, 0.030), (0.034, 0.262), (0.012, 0.322), (-0.040, 0.328)], 0.188, "gunmetal", bevel=0.007, segments=2)
    # Visera de chapa doblada.
    box((0.206, 0.082, 0.005), (0, 0.002, 0.329), "worn", rot("X", -11), 0.0015)
    for s in (-1, 1):
        prism([(-0.040, 0.332), (0.040, 0.322), (0.036, 0.300), (-0.040, 0.262)], 0.004, "worn", (s * 0.1005, 0, 0), bevel=0.001)
    # Las dos luces, arriba, donde se ven de lejos.
    for x, mat in ((0.047, "stop"), (-0.047, "go")):
        lamp((x, 0.030, 0.232), 0.0285, mat, 16)
    # Franja del color.
    box((0.190, 0.004, 0.034), (0, 0.0345, 0.172), paint, bevel=0.001, uv=4)
    # Ranura: dos labios con el hueco en el medio, a la derecha de quien mira.
    x = -0.056
    for s in (-1, 1):
        prism([(0.030, 0.016), (0.044, 0.026), (0.047, 0.040), (0.047, 0.136), (0.044, 0.148), (0.030, 0.154)], 0.012, "worn", (x + s * 0.0125, 0, 0), bevel=0.0025)
    box((0.013, 0.004, 0.134), (x, 0.0345, 0.085), "bore")
    # Flechas: la tarjeta baja.
    for z in (0.121, 0.085, 0.049):
        chevron(0.034, 0.0352, z, 0.052, 0.011, "mark", -1)
    screws((-0.098, 0.098), (0.018, 0.314), -0.037, 0.0055, "gunmetal")
    # Caño de los cables, que sube.
    cyl((0.055, -0.020, 0.318), (0.055, -0.020, 0.340), 0.013, "worn", sides=10)


def card_reader_far(color):
    box((0.22, 0.012, 0.34), (0, -0.044, 0.17), "worn", uv=4)
    box((0.188, 0.074, 0.312), (0, -0.003, 0.168), "gunmetal", uv=4)
    box((0.206, 0.082, 0.006), (0, 0.004, 0.328), "worn")
    for x, mat in ((0.047, "stop"), (-0.047, "go")):
        cyl((x, 0.03, 0.232), (x, 0.047, 0.232), 0.030, mat, 0.018, sides=8)
    box((0.190, 0.004, 0.034), (0, 0.0365, 0.172), f"paint_{color}", uv=4)
    box((0.036, 0.014, 0.138), (-0.056, 0.040, 0.085), "worn")
    box((0.052, 0.003, 0.09), (0.034, 0.0355, 0.085), "mark")


def fuse_box():
    """Gabinete sin tapa: barras de cobre, aisladores y las pinzas donde calza el fusible."""
    flat("ceramic", (0.60, 0.56, 0.47), 0.45)
    flat("on_ceramic", (0.70, 0.66, 0.54), 0.4)
    flat("on_cap", (0.52, 0.33, 0.10), 0.35)
    flat("on_band", (0.52, 0.10, 0.05), 0.5)
    w, h, d, t = 0.46, 0.64, 0.16, 0.012
    box((w, t, h), (0, -0.09 + t / 2, 0.35), "gunmetal", bevel=0.002, uv=2)
    for s in (-1, 1):
        box((t, d, h), (s * (w / 2 - t / 2), -0.09 + d / 2, 0.35), "olive", bevel=0.003, uv=2)
        box((w, d, t), (0, -0.09 + d / 2, 0.35 + s * (h / 2 - t / 2)), "olive", bevel=0.003, uv=2)
        # Pestaña del frente, y orejas para amurarlo.
        box((0.022, 0.006, h), (s * (w / 2 - 0.011), 0.071, 0.35), "olive", bevel=0.002, uv=2)
        box((w, 0.006, 0.022), (0, 0.071, 0.35 + s * (h / 2 - 0.011)), "olive", bevel=0.002, uv=2)
        for z in (0.09, 0.61):
            box((0.034, 0.008, 0.05), (s * 0.233, -0.086, z), "worn", bevel=0.002)
            bolt((s * 0.241, -0.081, z), (0, 1, 0), 0.006, "gunmetal")
    # Techito.
    box((0.50, 0.178, 0.008), (0, 0.0, 0.684), "olive", rot("X", -5), 0.003, uv=2)
    # Placa de montaje.
    box((0.38, 0.010, 0.54), (0, -0.072, 0.345), "panel", bevel=0.003, uv=2)
    # Barras y aisladores.
    for x in (-0.115, 0.115):
        box((0.030, 0.007, 0.17), (x, -0.030, 0.150), "copper", bevel=0.0015, uv=5)
        for z in (0.085, 0.205):
            lathe([(0.019, 0), (0.019, 0.007), (0.014, 0.010), (0.018, 0.014), (0.018, 0.021), (0.013, 0.024), (0.012, 0.033), (0, 0.033)], "ceramic", (x, -0.067, z), FRONT, 12)
            bolt((x, -0.026, z), (0, 1, 0), 0.0075, "brass")
    # Pinzas del fusible: dos horquillas sobre su base.
    z = 0.335
    for s in (-1, 1):
        x = s * 0.115
        box((0.060, 0.030, 0.085), (x, -0.052, z), "ceramic", bevel=0.004)
        for k in (-1, 1):
            tube(smooth_path([(x, -0.037, z + k * 0.010), (x, -0.028, z + k * 0.030), (x, -0.004, z + k * 0.034), (x, 0.016, z + k * 0.026), (x, 0.026, z + k * 0.031)], 3), 0.0048, "copper", 6)
        tube(smooth_path([(x, -0.030, 0.232), (x, -0.036, 0.262), (x, -0.036, 0.290), (x, -0.045, 0.300)], 3), 0.007, "copper", 7)
        tube(smooth_path([(x, -0.040, 0.372), (x * 0.96, -0.022, 0.41), (x * 0.72, -0.022, 0.455), (x * 0.5, -0.045, 0.49)], 4), 0.0075, "cable", 7)
    # El fusible, solo cuando esta puesto.
    cyl((-0.084, 0.002, z), (0.084, 0.002, z), 0.0235, "on_ceramic", sides=16)
    for s in (-1, 1):
        cyl((s * 0.076, 0.002, z), (s * 0.146, 0.002, z), 0.0262, "on_cap", sides=16, bevel=0.002)
    cyl((-0.016, 0.002, z), (0.016, 0.002, z), 0.0242, "on_band", sides=16)
    # Luces y chapita de peligro.
    box((0.25, 0.024, 0.078), (0, -0.056, 0.545), "gunmetal", bevel=0.005)
    for x, mat in ((0.062, "stop"), (-0.062, "go")):
        lamp((x, -0.045, 0.545), 0.026, mat, 16)
    lathe([(0.044, 0), (0.044, 0.002), (0.041, 0.003), (0, 0.003)], "hazard", (0, -0.067, 0.425), FRONT @ rot("Z", -90), 3)
    for dx, dz, a, ln in ((0.0035, 0.013, 22, 0.020), (0.0, 0.0035, -58, 0.014), (-0.0035, -0.006, 22, 0.020)):
        box((0.0052, 0.0016, ln), (dx, -0.0636, 0.424 + dz), "bore", rot("Y", a))
    # Caños de entrada.
    for x in (-0.13, 0.13):
        cyl((x, -0.03, 0.655), (x, -0.03, 0.70), 0.020, "worn", sides=12)
        lathe([(0.027, 0), (0.027, 0.012), (0.021, 0.014)], "worn", (x, -0.03, 0.020), rot("X", 180), 6)
        cyl((x, -0.03, 0.0), (x, -0.03, 0.035), 0.020, "worn", sides=12)


def fuse_box_far():
    for n, c in (("ceramic", (0.60, 0.56, 0.47)), ("on_ceramic", (0.70, 0.66, 0.54)), ("on_cap", (0.52, 0.33, 0.10))):
        flat(n, c, 0.45)
    box((0.46, 0.012, 0.64), (0, -0.084, 0.35), "gunmetal", uv=2)
    for s in (-1, 1):
        box((0.014, 0.16, 0.64), (s * 0.223, -0.01, 0.35), "olive", uv=2)
    box((0.46, 0.16, 0.014), (0, -0.01, 0.037), "olive", uv=2)
    box((0.50, 0.178, 0.014), (0, 0, 0.684), "olive", uv=2)
    box((0.38, 0.010, 0.54), (0, -0.072, 0.345), "panel", uv=2)
    for s in (-1, 1):
        box((0.034, 0.03, 0.17), (s * 0.115, -0.05, 0.150), "copper", uv=5)
        box((0.060, 0.030, 0.085), (s * 0.115, -0.052, 0.335), "ceramic")
        box((0.07, 0.052, 0.052), (s * 0.111, 0.002, 0.335), "on_cap")
    box((0.16, 0.046, 0.046), (0, 0.002, 0.335), "on_ceramic")
    for x, mat in ((0.062, "stop"), (-0.062, "go")):
        cyl((x, -0.05, 0.545), (x, -0.028, 0.545), 0.030, mat, 0.02, sides=8)


def lever(kind, down):
    """Palanca con puño; el eje esta en (0, 0,02, 0,20)."""
    flat(f"{kind}_bar", (0.17, 0.165, 0.155), 0.5)
    flat(f"{kind}_knob", (0.50, 0.040, 0.026), 0.42)
    turn = rot("X", 180 + 28 if down else -28)
    at = Vector((0, 0.012, 0.205))
    go = lambda p: at + turn @ Vector(p)
    for s in (-1, 1):
        a, b = go((s * 0.052, 0, 0)), go((s * 0.030, 0, 0.088))
        cyl(a, b, 0.0075, f"{kind}_bar", sides=8)
    cyl(go((-0.052, 0, 0.092)), go((0.052, 0, 0.092)), 0.0145, f"{kind}_knob", sides=12, bevel=0.004)


def timed_switch():
    """Caja con palanca grande y un reloj de cuerda abajo; arriba, las dos luces."""
    box((0.28, 0.012, 0.42), (0, -0.074, 0.21), "worn", bevel=0.004, uv=4)
    prism([(-0.070, 0.014), (-0.012, 0.014), (0.000, 0.028), (0.000, 0.392), (-0.012, 0.406), (-0.070, 0.406)], 0.236, "yellow", bevel=0.007, segments=2, uv=2)
    screws((-0.129, 0.129), (0.020, 0.400), -0.067, 0.006, "gunmetal")
    # Luces.
    for x, mat in ((0.060, "stop"), (-0.060, "go")):
        lamp((x, -0.002, 0.348), 0.0265, mat, 16)
    # Placa oscura con el eje de la palanca.
    box((0.150, 0.006, 0.150), (0, 0.001, 0.205), "gunmetal", bevel=0.003)
    box((0.040, 0.005, 0.120), (0, 0.004, 0.205), "bore")
    for s in (-1, 1):
        cyl((s * 0.040, 0.012, 0.205), (s * 0.062, 0.012, 0.205), 0.0165, "worn", sides=12, bevel=0.003)
        box((0.012, 0.018, 0.040), (s * 0.051, 0.004, 0.205), "worn", bevel=0.002)
    lever("off", False)
    lever("on", True)
    # Reloj: esfera clara, marcas y aguja; cuenta hacia cero.
    lathe([(0.052, 0), (0.052, 0.010), (0.047, 0.013), (0.043, 0.010), (0.043, 0.005)], "worn", (0.0, -0.001, 0.078), FRONT, 24)
    lathe([(0.044, 0.004), (0, 0.004)], "mark", (0.0, -0.001, 0.078), FRONT, 20)
    for k in range(12):
        a = k * math.pi / 6
        r = 0.036
        box((0.0032 if k % 3 else 0.0055, 0.0015, 0.010), (r * math.sin(a), 0.0038, 0.078 + r * math.cos(a)), "bore", rot("Y", math.degrees(a)))
    box((0.005, 0.0022, 0.040), (0.0105, 0.0052, 0.0915), "hazard", rot("Y", 38))
    cyl((0, 0.002, 0.078), (0, 0.010, 0.078), 0.007, "worn", sides=10)
    cyl((0.075, -0.035, 0.400), (0.075, -0.035, 0.420), 0.016, "worn", sides=10)


def timed_switch_far():
    box((0.28, 0.012, 0.42), (0, -0.074, 0.21), "worn", uv=4)
    box((0.236, 0.070, 0.392), (0, -0.035, 0.21), "yellow", uv=2)
    box((0.150, 0.006, 0.150), (0, 0.001, 0.205), "gunmetal")
    for x, mat in ((0.060, "stop"), (-0.060, "go")):
        cyl((x, -0.002, 0.348), (x, 0.014, 0.348), 0.030, mat, 0.018, sides=8)
    lathe([(0.05, 0), (0.046, 0.010), (0, 0.010)], "mark", (0.0, -0.001, 0.078), FRONT, 8)
    for kind, down in (("off", False), ("on", True)):
        flat(f"{kind}_bar", (0.17, 0.165, 0.155), 0.5)
        flat(f"{kind}_knob", (0.50, 0.040, 0.026), 0.42)
        turn = rot("X", 180 + 28 if down else -28)
        at = Vector((0, 0.012, 0.205))
        box((0.09, 0.014, 0.09), at + turn @ Vector((0, 0, 0.045)), f"{kind}_bar", turn)
        box((0.104, 0.027, 0.027), at + turn @ Vector((0, 0, 0.092)), f"{kind}_knob", turn)


def exit_button():
    """Boton de golpe, verde y grande, con flecha hacia afuera."""
    box((0.20, 0.010, 0.26), (0, -0.035, 0.13), "worn", bevel=0.004, uv=4)
    box((0.170, 0.034, 0.228), (0, -0.016, 0.13), "hazard", bevel=0.006)
    box((0.150, 0.005, 0.206), (0, 0.002, 0.13), "gunmetal", bevel=0.003)
    # Aro protector y boton.
    lathe([(0.062, 0), (0.062, 0.012), (0.055, 0.016), (0.050, 0.012), (0.050, 0)], "worn", (0, 0.003, 0.158), FRONT, 24)
    lathe([(0.030, 0), (0.030, 0.012), (0.044, 0.014), (0.0445, 0.022), (0.038, 0.030), (0.020, 0.0345), (0, 0.0355)], "go", (0, 0.003, 0.158), FRONT, 24, angle=50)
    # Flecha.
    box((0.060, 0.0022, 0.011), (0.010, 0.0052, 0.062), "mark")
    chevron(-0.024, 0.0052, 0.062, 0.050, 0.011, "mark", 1, rot("Y", -90))
    screws((-0.092, 0.092), (0.012, 0.248), -0.030, 0.005, "gunmetal")
    cyl((0, -0.018, 0.240), (0, -0.018, 0.260), 0.012, "worn", sides=10)


def exit_button_far():
    box((0.20, 0.010, 0.26), (0, -0.035, 0.13), "worn", uv=4)
    box((0.170, 0.036, 0.228), (0, -0.016, 0.13), "hazard")
    box((0.150, 0.005, 0.206), (0, 0.003, 0.13), "gunmetal")
    cyl((0, 0.003, 0.158), (0, 0.037, 0.158), 0.046, "go", 0.034, sides=12)
    box((0.080, 0.002, 0.030), (0, 0.0065, 0.062), "mark")


def dome(x, mat, sides=18):
    """Media esfera alta que tambien se ve de costado, con su jaula."""
    r, z, y = 0.049, 0.105, 0.012
    lathe([(0.058, -0.014), (0.058, 0.008), (0.052, 0.012), (0.049, 0.012)], "worn", (x, y - 0.012, z), FRONT, sides)
    lathe([(r, 0.0), (r, 0.030)] + [(r * math.cos(a), 0.030 + r * 0.72 * math.sin(a)) for a in (0.4, 0.8, 1.15)] + [(0, 0.030 + r * 0.72)], mat, (x, y - 0.004, z), FRONT, sides, angle=60)


def beacon():
    """Dos lentes de barco con jaula, bajo un techito: roja a la izquierda de quien mira, verde a la derecha."""
    box((0.26, 0.012, 0.205), (0, -0.094, 0.1025), "worn", bevel=0.004, uv=4)
    box((0.236, 0.092, 0.150), (0, -0.046, 0.105), "gunmetal", bevel=0.009, uv=3)
    for x, mat in ((0.060, "stop"), (-0.060, "go")):
        dome(x, mat)
        for a in (90, 0):
            t = rot("Y", a)
            pts = [Vector((-0.055, 0.004, 0)), Vector((-0.054, 0.050, 0)), Vector((-0.030, 0.084, 0)), Vector((0, 0.092, 0)), Vector((0.030, 0.084, 0)), Vector((0.054, 0.050, 0)), Vector((0.055, 0.004, 0))]
            tube(smooth_path([Vector((x, 0, 0.105)) + t @ p for p in pts], 2), 0.0032, "worn", 5)
    box((0.26, 0.190, 0.008), (0, -0.002, 0.209), "worn", rot("X", -4), 0.002)
    for s in (-1, 1):
        prism([(-0.094, 0.206), (0.080, 0.200), (-0.030, 0.150), (-0.094, 0.120)], 0.004, "worn", (s * 0.127, 0, 0), bevel=0.001)
    screws((-0.118, 0.118), (0.014,), -0.087, 0.006, "gunmetal")
    cyl((0, -0.055, 0.0), (0, -0.055, 0.034), 0.014, "worn", sides=10)


def beacon_far():
    box((0.236, 0.10, 0.165), (0, -0.05, 0.1), "gunmetal", uv=3)
    box((0.26, 0.190, 0.010), (0, -0.002, 0.208), "worn")
    for x, mat in ((0.060, "stop"), (-0.060, "go")):
        cyl((x, 0.0, 0.105), (x, 0.045, 0.105), 0.050, mat, 0.047, sides=12)
        cyl((x, 0.045, 0.105), (x, 0.078, 0.105), 0.047, mat, 0.018, sides=12)


# --- Puerta ------------------------------------------------------------------------------------------------------------
def security_door(color):
    """Hoja de chapa con bastidor, refuerzos en cruz, franja del color y tirador; igual de los dos lados."""
    paint = f"paint_{color}"
    w, h = 1.2, 2.2
    box((w - 0.03, 0.052, h - 0.02), (w / 2 + 0.006, 0, h / 2), "gunmetal", bevel=0.004, uv=1.1)
    for s in (-1, 1):
        y = s * 0.036
        turn = None if s > 0 else rot("Z", 180)
        # Bastidor.
        for x in (0.062, w - 0.062):
            box((0.112, 0.022, h - 0.02), (x + (0.006 if x < 0.5 else -0.006), y, h / 2), "worn", bevel=0.004, uv=1.6)
        for z in (0.075, 0.96, 1.72, h - 0.066):
            box((w - 0.24, 0.022, 0.112), (w / 2, y, z), "worn", bevel=0.004, uv=1.6)
        # Refuerzos en diagonal del panel de abajo.
        L = math.hypot(w - 0.26, 0.77)
        a = math.degrees(math.atan2(0.77, w - 0.26))
        for k in (-1, 1):
            box((L, 0.010 + 0.002 * k, 0.050), (w / 2, s * 0.031, 0.518), "gunmetal", rot("Y", k * a), 0.002, uv=1.6)
        # Franja del color, a la altura de los ojos.
        box((w - 0.25, 0.012, 0.300), (w / 2, s * 0.031, 1.50), paint, bevel=0.003, uv=1.2)
        for z in (1.335, 1.665):
            box((w - 0.25, 0.014, 0.022), (w / 2, s * 0.032, z), "gunmetal", bevel=0.002, uv=1.6)
        # Mirilla enrejada.
        box((0.36, 0.010, 0.13), (w / 2, s * 0.034, 1.90), "worn", bevel=0.003)
        box((0.30, 0.004, 0.075), (w / 2, s * 0.0385, 1.90), "bore")
        for i in range(5):
            cyl((w / 2 - 0.12 + 0.06 * i, s * 0.040, 1.86), (w / 2 - 0.12 + 0.06 * i, s * 0.040, 1.94), 0.0055, "worn", sides=6)
        # Tirador y chapon de la cerradura.
        x = w - 0.075
        box((0.085, 0.008, 0.30), (x, s * 0.046, 1.13), "gunmetal", bevel=0.002)
        for z in (1.02, 1.24):
            cyl((x, s * 0.046, z), (x, s * 0.0465, z), 0.012, "worn", sides=8)
        tube(smooth_path([(x, s * 0.040, 1.015), (x, s * 0.0495, 1.03), (x, s * 0.0495, 1.13), (x, s * 0.0495, 1.23), (x, s * 0.040, 1.245)], 3), 0.0105, "worn", 8)
        # Remaches.
        for x in (0.068, w - 0.068):
            for i in range(8):
                z = 0.16 + i * 0.27
                if not (x > 0.6 and 0.95 < z < 1.3):
                    bolt((x, s * 0.046, z), (0, s, 0), 0.0085, "gunmetal", 6)
        for z in (0.075, h - 0.066):
            for i in range(4):
                bolt((0.24 + i * 0.24, s * 0.046, z), (0, s, 0), 0.0085, "gunmetal", 6)
    # Bisagras.
    for z in (0.28, 1.10, 1.92):
        cyl((0.012, 0, z - 0.075), (0.012, 0, z + 0.075), 0.019, "worn", sides=12, bevel=0.003)
    # Pasadores.
    for z in (0.52, 1.13, 1.78):
        cyl((w - 0.02, 0, z), (w - 0.002, 0, z), 0.016, "worn", sides=10)


def security_door_far(color):
    w, h = 1.2, 2.2
    box((w - 0.02, 0.060, h - 0.01), (w / 2 + 0.006, 0, h / 2), "gunmetal", uv=1.1)
    for x in (0.07, w - 0.07):
        box((0.112, 0.092, h - 0.02), (x, 0, h / 2), "worn", uv=1.6)
    for z in (0.075, 0.96, 1.72, h - 0.066):
        box((w - 0.24, 0.092, 0.112), (w / 2, 0, z), "worn", uv=1.6)
    box((w - 0.25, 0.074, 0.330), (w / 2, 0, 1.50), f"paint_{color}", uv=1.2)
    box((0.30, 0.076, 0.075), (w / 2, 0, 1.90), "bore")


# --- Sueltos -----------------------------------------------------------------------------------------------------------
def rounded(w, d, r, z0, z1, mat, at=(0, 0), chamfer=0.0):
    """Placa de esquinas redondeadas, acostada."""
    pts = []
    for cx, cy, a0 in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90), (-w / 2 + r, -d / 2 + r, 180), (w / 2 - r, -d / 2 + r, 270)):
        for k in range(4):
            a = math.radians(a0 + 30 * k)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    # `prism` pide (y, z) y da el espesor en x: se lo acuesta.
    turn = rot("Y", -90)
    return prism([(y, x) for x, y in pts], z1 - z0, mat, (at[0], at[1], (z0 + z1) / 2), turn, bevel=chamfer)


def card(color):
    """Tarjeta de plastico con chip, banda magnetica por debajo y su franja clara."""
    c = PLASTIC[color]
    flat("plastic", c, 0.38)
    flat("plastic_dark", tuple(v * 0.42 for v in c), 0.45)
    flat("stripe", (0.66, 0.64, 0.57), 0.5)
    flat("chip", (0.62, 0.42, 0.13), 0.3)
    flat("tape", (0.02, 0.018, 0.017), 0.5)
    rounded(0.110, 0.070, 0.0065, 0.0012, 0.0046, "plastic", chamfer=0.0008)
    box((0.1085, 0.012, 0.0008), (0, 0.021, 0.0008), "tape")
    box((0.1096, 0.0115, 0.0005), (0, -0.0165, 0.0048), "stripe")
    box((0.1096, 0.0030, 0.0005), (0, -0.0070, 0.0048), "plastic_dark")
    # Chip con sus contactos.
    rounded(0.017, 0.0135, 0.002, 0.0044, 0.0052, "chip", (0.032, 0.013))
    for x in (0.0285, 0.0355):
        box((0.0008, 0.0135, 0.0004), (x, 0.013, 0.00525), "plastic_dark")
    box((0.017, 0.0008, 0.0004), (0.032, 0.013, 0.00525), "plastic_dark")
    # Tres puntas de flecha en relieve: para donde se pasa.
    for k in range(3):
        for s in (-1, 1):
            box((0.0032, 0.0135, 0.0007), (-0.018 - 0.0095 * k, 0.014 + s * 0.0042, 0.0048), "stripe", rot("Z", s * 42))
    # Ojal con el aro del que colgaba.
    lathe([(0.0062, 0), (0.0062, 0.0012), (0.0036, 0.0012), (0.0036, 0)], "chip", (-0.0455, -0.0265 + 0.0535, 0.0043), None, 12)
    cyl((-0.0455, 0.027, 0.0044), (-0.0455, 0.027, 0.0048), 0.0036, "tape", sides=10)


def pickup(kind):
    if kind != "fuse":
        return card(kind)
    # Fusible de cartucho, acostado.
    flat("ceramic", (0.70, 0.66, 0.54), 0.4)
    flat("band", (0.52, 0.10, 0.05), 0.5)
    r = 0.0205
    cyl((-0.052, 0, r), (0.052, 0, r), 0.0180, "ceramic", sides=18)
    cyl((-0.013, 0, r), (0.013, 0, r), 0.0186, "band", sides=18)
    for s in (-1, 1):
        cyl((s * 0.046, 0, r), (s * 0.078, 0, r), 0.0205, "brass", sides=18, bevel=0.002, uv=8)
        cyl((s * 0.043, 0, r), (s * 0.047, 0, r), 0.0212, "copper", sides=18)
        box((0.030, 0.0045, 0.022), (s * 0.090, 0, r), "copper", bevel=0.001, uv=8)


def pickup_far(kind):
    if kind != "fuse":
        flat("plastic", PLASTIC[kind], 0.38)
        flat("stripe", (0.66, 0.64, 0.57), 0.5)
        box((0.110, 0.070, 0.0040), (0, 0, 0.002), "plastic")
        box((0.1096, 0.0115, 0.0005), (0, -0.0165, 0.0043), "stripe")
        return
    flat("ceramic", (0.70, 0.66, 0.54), 0.4)
    flat("band", (0.52, 0.10, 0.05), 0.5)
    cyl((-0.050, 0, 0.0205), (0.050, 0, 0.0205), 0.018, "ceramic", sides=8)
    cyl((-0.013, 0, 0.0205), (0.013, 0, 0.0205), 0.0186, "band", sides=8)
    for s in (-1, 1):
        cyl((s * 0.046, 0, 0.0205), (s * 0.078, 0, 0.0205), 0.0205, "brass", sides=8, uv=8)
        box((0.030, 0.0045, 0.022), (s * 0.090, 0, 0.0205), "copper", uv=8)


# --- Cajas -------------------------------------------------------------------------------------------------------------
def carry(x, z, mat="rope"):
    """Manija de soga en una punta."""
    s = 1 if x > 0 else -1
    for y in (-0.085, 0.085):
        box((0.014, 0.034, 0.050), (x + s * 0.006, y, z + 0.02), "gunmetal", bevel=0.003)
    tube(smooth_path([(x + s * 0.012, -0.085, z + 0.015), (x + s * 0.024, -0.072, z - 0.035), (x + s * 0.026, 0, z - 0.052), (x + s * 0.024, 0.072, z - 0.035), (x + s * 0.012, 0.085, z + 0.015)], 4), 0.0095, mat, 7)


def latch(x, y, z, mat="worn"):
    """Cierre a presion, lo que queda en el cajon: chapa, palanca y su perno."""
    box((0.062, 0.008, 0.058), (x, y, z - 0.052), "gunmetal", bevel=0.002)
    box((0.046, 0.012, 0.070), (x, y + 0.006, z - 0.026), mat, bevel=0.0035)
    cyl((x - 0.030, y + 0.010, z - 0.004), (x + 0.030, y + 0.010, z - 0.004), 0.0052, mat, sides=8)


def catch(x, y, z, mat="worn"):
    """Lo que se va con la tapa: el gancho donde traba la palanca."""
    box((0.056, 0.010, 0.024), (x, y + 0.002, z + 0.032), "gunmetal", bevel=0.002)
    box((0.034, 0.013, 0.012), (x, y + 0.008, z + 0.026), mat, bevel=0.002)


def knuckles(x, axis, half, r, moving, mat="gunmetal"):
    """Bisagra de tres nudos: el del medio va con la tapa. Suma la hoja atornillada de su lado."""
    y, z = axis
    third = half / 3
    for a, b in (((-third, third),) if moving else ((-half, -third - 0.001), (third + 0.001, half))):
        cyl((x + a, y, z), (x + b, y, z), r, mat, sides=10, bevel=r * 0.15)
    if moving:
        # Corta: apenas agarra el canto de la tapa, que arriba se angosta.
        box((2 * third, 0.007, 0.018), (x, y + r * 0.35, z + 0.009), mat, bevel=0.002)
        return
    box((2 * half, 0.006, 0.052), (x, y + r * 0.55, z - 0.031), mat, bevel=0.002)
    for s in (-1, 1):
        bolt((x + s * half * 0.62, y + r * 0.55 - 0.003, z - 0.036), (0, -1, 0), 0.0065, "worn")


CRATE = (1.04, 0.53)
CRATE_AXIS = (-CRATE[1] / 2 - 0.018, 0.437)


def military_crate_body():
    """Cajon de chapa verde: nervaduras, cierres y marcas gastadas; adentro, espuma con sus huecos."""
    flat("stencil", (0.24, 0.23, 0.155), 0.9)
    w, d = CRATE
    for x in (-0.36, 0.36):
        box((0.10, d - 0.02, 0.045), (x, 0, 0.0225), "gunmetal", bevel=0.004, uv=2)
    rings([(w - 0.02, d - 0.02, 0.0425, 0.004), (w, d, 0.0525, 0.010), (w, d, 0.4215, 0.010), (w - 0.012, d - 0.012, 0.4275, 0.008), (w - 0.040, d - 0.040, 0.4275, 0.004)], "olive", first=True)
    # Pestaña doblada hacia adentro y paredes.
    rings([(w - 0.040, d - 0.040, 0.4275, 0.004), (w - 0.044, d - 0.044, 0.4235, 0.004), (w - 0.044, d - 0.044, 0.407, 0.004), (w - 0.030, d - 0.030, 0.405, 0.004), (w - 0.030, d - 0.030, 0.060, 0.004)], "olive", last=True)
    # Forro de espuma: paredes gruesas, piso y los tabiques que separan los huecos.
    iw, id_ = w - 0.031, d - 0.031
    rings([(iw, id_, 0.345, 0.004), (iw - 0.016, id_ - 0.016, 0.352, 0.006), (iw - 0.040, id_ - 0.040, 0.350, 0.010), (iw - 0.054, id_ - 0.054, 0.338, 0.014), (iw - 0.060, id_ - 0.060, 0.115, 0.014)], "foam", last=True, uv=6)
    fw, fd = iw - 0.062, id_ - 0.062
    box((fw, 0.050, 0.085), (0, 0.045, 0.150), "foam", bevel=0.012, uv=6)
    for x in (-0.13, 0.22):
        box((0.050, fd / 2 + 0.030, 0.085), (x, -fd / 4 + 0.015, 0.149), "foam", bevel=0.012, uv=6)
    for x in (-0.30, 0.30):
        box((0.070, fd / 2 - 0.045, 0.060), (x, fd / 4 + 0.022, 0.136), "foam", bevel=0.012, uv=6)
    # Nervaduras del cuerpo y esquineros.
    for s in (-1, 1):
        for x in (-0.33, 0.33):
            box((0.042, 0.016, 0.35), (x, s * (d / 2 + 0.004), 0.235), "olive", bevel=0.005, uv=1.3)
        box((w + 0.008, 0.012, 0.034), (0, s * (d / 2 + 0.003), 0.075), "olive", bevel=0.004, uv=1.3)
        for x in (-w / 2, w / 2):
            for z in (0.075, 0.385):
                k = 1 if x > 0 else -1
                box((0.066, 0.010, 0.066), (x - k * 0.024, s * (d / 2 + 0.004), z), "gunmetal", bevel=0.003)
                box((0.010, 0.066, 0.066), (x + k * 0.004, s * (d / 2 - 0.024), z), "gunmetal", bevel=0.003)
                bolt((x - k * 0.032, s * (d / 2 + 0.009), z), (0, s, 0), 0.007, "worn")
    for x in (-0.20, 0.20):
        latch(x, d / 2 + 0.012, 0.425)
        knuckles(x, CRATE_AXIS, 0.055, 0.011, False)
    for s in (-1, 1):
        carry(s * w / 2, 0.29)
    # Marcas: tres barras inclinadas y una linea; nada escrito.
    y = d / 2 + 0.0008
    for i in range(3):
        box((0.020, 0.0016, 0.095), (-0.055 + i * 0.042, y, 0.225), "stencil", rot("Y", 24))
    box((0.20, 0.0016, 0.010), (0.0, y, 0.150), "stencil")


def military_crate_lid():
    """Tapa honda: pestaña de chapa que calza por afuera del cajon; por dentro, refuerzos y una plancha de espuma."""
    flat("stencil", (0.24, 0.23, 0.155), 0.9)
    w, d = CRATE
    seat = 0.4285
    rings([(w - 0.030, d - 0.030, seat), (w + 0.003, d + 0.003, seat), (w + 0.003, d + 0.003, 0.422), (w + 0.026, d + 0.026, 0.422), (w + 0.030, d + 0.030, 0.426), (w + 0.030, d + 0.030, 0.450), (w + 0.020, d + 0.018, 0.452)], "gunmetal", uv=2)
    rings([(w + 0.018, d + 0.016, 0.4515, 0.006), (w + 0.036, d + 0.034, 0.462, 0.014), (w + 0.021, d + 0.016, 0.548, 0.014), (w - 0.008, d - 0.012, 0.561, 0.006)], "olive", last=True)
    # Por dentro.
    rings([(w - 0.040, d - 0.040, 0.546, 0.010), (w - 0.030, d - 0.030, 0.536, 0.010), (w - 0.030, d - 0.030, seat, 0.010)], "olive", first=True)
    for x in (-0.33, 0.33):
        box((0.060, d - 0.034, 0.024), (x, 0, 0.535), "gunmetal", bevel=0.007, uv=2)
        for y in (-0.19, 0.19):
            bolt((x, y, 0.523), (0, 0, -1), 0.008, "worn")
    for y in (-0.18, 0.18):
        box((w - 0.40, 0.030, 0.018), (0, y, 0.538), "gunmetal", bevel=0.005, uv=2)
    box((0.585, 0.315, 0.032), (0, 0, 0.532), "foam", bevel=0.012, uv=6)
    for x in (-0.432, 0.432):
        box((0.120, 0.400, 0.026), (x, 0, 0.535), "foam", bevel=0.010, uv=6)
    for x in (-0.33, 0.33):
        box((0.052, d + 0.012, 0.012), (x, 0, 0.565), "olive", bevel=0.004, uv=1.3)
    for x in (-0.20, 0.20):
        catch(x, d / 2 + 0.014, 0.425)
        knuckles(x, CRATE_AXIS, 0.055, 0.011, True)
    for i in range(2):
        box((0.030, 0.22, 0.0016), (0.02 + i * 0.066, 0.0, 0.5614), "stencil", rot("Z", 24))


def military_crate_body_far():
    w, d = CRATE
    for x in (-0.36, 0.36):
        box((0.10, 0.50, 0.045), (x, 0, 0.0225), "gunmetal", uv=2)
    rings([(w, d + 0.01, 0.0425), (w, d + 0.01, 0.4275), (w - 0.035, d - 0.035, 0.4275), (w - 0.035, d - 0.035, 0.345)], "olive", first=True)
    rings([(w - 0.035, d - 0.035, 0.345), (w - 0.09, d - 0.09, 0.345), (w - 0.09, d - 0.09, 0.125)], "foam", last=True, uv=6)
    for x in (-0.20, 0.20):
        box((0.06, 0.02, 0.07), (x, 0.28, 0.385), "worn")
    for s in (-1, 1):
        for x in (-0.33, 0.33):
            box((0.042, 0.012, 0.35), (x, s * 0.274, 0.235), "olive", uv=1.3)
        box((0.02, 0.18, 0.03), (s * 0.53, 0, 0.25), "rope")
    flat("stencil", (0.24, 0.23, 0.155), 0.9)
    for i in range(3):
        box((0.020, 0.0016, 0.095), (-0.055 + i * 0.042, d / 2 + 0.006, 0.225), "stencil", rot("Y", 24))
    box((0.20, 0.0016, 0.010), (0.0, d / 2 + 0.006, 0.150), "stencil")


def military_crate_lid_far():
    w, d = CRATE
    rings([(w - 0.03, d - 0.03, 0.4285), (w + 0.030, d + 0.030, 0.4285), (w + 0.030, d + 0.030, 0.452)], "gunmetal", uv=2)
    rings([(w + 0.036, d + 0.034, 0.452, 0.014), (w + 0.021, d + 0.016, 0.548, 0.014), (w - 0.008, d - 0.012, 0.561, 0.006)], "olive", last=True)
    for x in (-0.33, 0.33):
        box((0.052, d + 0.012, 0.012), (x, 0, 0.565), "olive", uv=1.3)
    for i in range(2):
        box((0.030, 0.22, 0.0016), (0.02 + i * 0.066, 0.0, 0.5614), "stencil", rot("Z", 24))
    rings([(w - 0.03, d - 0.03, 0.540), (w - 0.03, d - 0.03, 0.4285)], "olive", first=True)
    box((0.585, 0.315, 0.020), (0, 0, 0.532), "foam", uv=6)


VAULT = (1.03, 0.57)
VAULT_AXIS = (-VAULT[1] / 2 - 0.014, 0.500)


def pads(w, d, z0, z1, thick):
    """Acolchado en gajos contra las cuatro paredes."""
    for s in (-1, 1):
        for n, span, turn in ((5, w, 0), (3, d, 90)):
            wide = (span - (0 if n == 5 else 2 * thick)) / n
            for i in range(n):
                p = Vector((-(span - (0 if n == 5 else 2 * thick)) / 2 + wide * (i + 0.5), s * ((d if n == 5 else w) / 2 - thick / 2), (z0 + z1) / 2))
                box((wide - 0.002, thick, z1 - z0), rot("Z", turn) @ p, "foam", rot("Z", turn), thick * 0.42, 6)


def elite_crate_body():
    """Baul blindado: acero oscuro, cantoneras gruesas y dos trabas; paredes de cuatro dedos y acolchado."""
    w, d = VAULT
    for x in (-0.40, 0.40):
        box((0.11, d + 0.02, 0.050), (x, 0, 0.025), "worn", bevel=0.006, uv=2)
    rings([(w - 0.032, d - 0.032, 0.045, 0.006), (w, d, 0.061, 0.016), (w, d, 0.480, 0.016)], "gunmetal", first=True, uv=1.2)
    # Junta de goma, apenas mas alta que el canto de acero.
    rings([(w - 0.004, d - 0.004, 0.478, 0.016), (w + 0.012, d + 0.012, 0.479, 0.018), (w + 0.012, d + 0.012, 0.498, 0.018), (w + 0.008, d + 0.008, 0.500, 0.016), (w - 0.010, d - 0.010, 0.500, 0.014), (w - 0.012, d - 0.012, 0.495, 0.014)], "bore")
    rings([(w - 0.012, d - 0.012, 0.496, 0.014), (w - 0.082, d - 0.082, 0.496, 0.042), (w - 0.090, d - 0.090, 0.490, 0.042), (w - 0.090, d - 0.090, 0.445, 0.042)], "worn", uv=2)
    iw, id_ = w - 0.090, d - 0.090
    # La ochava de las esquinas tapa el dorso de las cantoneras.
    rings([(iw, id_, 0.445, 0.042), (iw, id_, 0.100, 0.042)], "gunmetal", last=True, uv=1.2)
    pads(iw - 0.002, id_ - 0.002, 0.095, 0.428, 0.030)
    # Piso acolchado y el soporte con cuna para lo largo.
    box((iw - 0.05, id_ - 0.05, 0.050), (0, 0, 0.110), "foam", bevel=0.014, uv=6)
    for x in (-0.27, 0.27):
        prism([(-0.15, 0.13), (0.15, 0.13), (0.15, 0.185), (0.085, 0.185), (0.055, 0.155), (0.005, 0.155), (-0.025, 0.185), (-0.055, 0.185), (-0.075, 0.165), (-0.105, 0.165), (-0.125, 0.185), (-0.15, 0.185)], 0.050, "foam", (x, 0, 0), None, 0.006, 6)
    for s in (-1, 1):
        for x in (-0.285, 0.285):
            box((0.120, 0.008, 0.390), (x, s * (d / 2 + 0.002), 0.262), "paint_red", uv=1.4)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box((0.078, 0.078, 0.400), (sx * (w / 2 - 0.024), sy * (d / 2 - 0.024), 0.265), "worn", bevel=0.012, uv=2)
            for z in (0.11, 0.42):
                bolt((sx * (w / 2 - 0.030), sy * (d / 2 + 0.015), z), (0, sy, 0), 0.010, "gunmetal")
                bolt((sx * (w / 2 + 0.015), sy * (d / 2 - 0.030), z), (sx, 0, 0), 0.010, "gunmetal")
    for s in (-1, 1):
        box((w - 0.15, 0.018, 0.050), (0, s * (d / 2 + 0.004), 0.440), "worn", bevel=0.004, uv=2)
        box((w - 0.15, 0.018, 0.050), (0, s * (d / 2 + 0.004), 0.085), "worn", bevel=0.004, uv=2)
    # Trabas con volante chico en el medio.
    y = d / 2 + 0.006
    box((0.210, 0.022, 0.215), (0, y, 0.270), "worn", bevel=0.006, uv=3)
    lathe([(0.054, 0.018), (0.062, 0.012), (0.070, 0.018), (0.062, 0.024), (0.054, 0.018)], "brass", (0, y + 0.004, 0.270), FRONT, 20)
    for k in range(3):
        a = k * math.pi / 3
        v = Vector((math.cos(a), 0, math.sin(a))) * 0.060
        cyl(Vector((0, y + 0.020, 0.270)) - v, Vector((0, y + 0.020, 0.270)) + v, 0.005, "brass", sides=6)
    cyl((0, y + 0.010, 0.270), (0, y + 0.030, 0.270), 0.016, "worn", sides=12, bevel=0.003)
    for x in (-0.150, 0.150):
        latch(x, d / 2 + 0.010, 0.500)
    for x in (-0.13, 0.13):
        knuckles(x, VAULT_AXIS, 0.075, 0.0125, False, "worn")
    # Manijas de caño en las puntas.
    for s in (-1, 1):
        x = s * (w / 2)
        tube(smooth_path([(x, -0.11, 0.36), (x + s * 0.026, -0.10, 0.36), (x + s * 0.030, -0.07, 0.36), (x + s * 0.030, 0.07, 0.36), (x + s * 0.026, 0.10, 0.36), (x, 0.11, 0.36)], 3), 0.0095, "worn", 8)
        for yy in (-0.11, 0.11):
            box((0.012, 0.045, 0.060), (x + s * 0.004, yy, 0.36), "worn", bevel=0.003)


def elite_crate_lid():
    """Tapa maciza: canto de acero, dos costillas atornilladas, acolchado y los dientes donde entran las trabas."""
    w, d = VAULT
    seat = 0.5005
    rings([(w - 0.090, d - 0.090, seat, 0.060), (w - 0.032, d - 0.032, seat, 0.012), (w + 0.016, d + 0.016, 0.522, 0.024), (w - 0.016, d - 0.018, 0.6415, 0.024), (w - 0.062, d - 0.064, 0.6655, 0.010)], "gunmetal", last=True, uv=1.2)
    rings([(w - 0.110, d - 0.110, 0.622, 0.056), (w - 0.090, d - 0.090, 0.604, 0.060), (w - 0.090, d - 0.090, seat, 0.060)], "gunmetal", first=True, uv=1.2)
    for x in (-0.285, 0.285):
        box((0.075, d - 0.096, 0.040), (x, 0, 0.604), "worn", bevel=0.010, uv=2)
        for y in (-0.19, 0.19):
            bolt((x, y, 0.584), (0, 0, -1), 0.011, "gunmetal")
    for x, wide in ((0, 0.485), (-0.392, 0.130), (0.392, 0.130)):
        n = 3 if wide > 0.2 else 1
        for i in range(n):
            box((wide / n - 0.002, d - 0.110, 0.034), (x + wide * ((i + 0.5) / n - 0.5), 0, 0.606), "foam", bevel=0.014, uv=6)
    for x in (-0.150, 0.150):
        box((0.070, 0.020, 0.042), (x, d / 2 - 0.054, 0.530), "worn", bevel=0.004, uv=2)
        cyl((x - 0.022, d / 2 - 0.066, 0.522), (x + 0.022, d / 2 - 0.066, 0.522), 0.008, "brass", sides=8)
        catch(x, d / 2 + 0.010, 0.500)
    # La franja roja sigue por la tapa.
    for s in (-1, 1):
        for x in (-0.285, 0.285):
            box((0.120, 0.008, 0.106), (x, s * (d / 2 + 0.0040), 0.584), "paint_red", rot("X", s * 5.5), uv=1.4)
    for x in (-0.285, 0.285):
        box((0.120, d - 0.075, 0.008), (x, 0, 0.6655), "paint_red", uv=1.4)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box((0.090, 0.090, 0.105), (sx * (w / 2 - 0.028), sy * (d / 2 - 0.030), 0.580), "worn", bevel=0.014, uv=2, taper=(0.86, 0.86))
    for x in (-0.13, 0.13):
        knuckles(x, VAULT_AXIS, 0.075, 0.0125, True, "worn")


def elite_crate_body_far():
    w, d = VAULT
    for x in (-0.40, 0.40):
        box((0.11, d, 0.050), (x, 0, 0.025), "worn", uv=2)
    rings([(w, d, 0.045), (w, d, 0.498)], "gunmetal", first=True, uv=1.2)
    rings([(w, d, 0.498), (w - 0.09, d - 0.09, 0.498), (w - 0.09, d - 0.09, 0.430)], "worn", uv=2)
    rings([(w - 0.09, d - 0.09, 0.430), (w - 0.15, d - 0.15, 0.430), (w - 0.15, d - 0.15, 0.130)], "foam", last=True, uv=6)
    for s in (-1, 1):
        for x in (-0.285, 0.285):
            box((0.120, 0.010, 0.430), (x, s * (d / 2 + 0.003), 0.270), "paint_red", uv=1.4)
        for y in (-1, 1):
            box((0.085, 0.085, 0.42), (s * (w / 2 - 0.026), y * (d / 2 - 0.026), 0.255), "worn", uv=2)
    box((0.210, 0.05, 0.215), (0, d / 2, 0.270), "worn", uv=3)
    box((0.10, 0.03, 0.10), (0, d / 2 + 0.018, 0.270), "brass")


def elite_crate_lid_far():
    w, d = VAULT
    rings([(w - 0.09, d - 0.09, 0.5005), (w + 0.010, d + 0.010, 0.5005), (w - 0.016, d - 0.018, 0.6415), (w - 0.062, d - 0.064, 0.6655)], "gunmetal", last=True, uv=1.2)
    rings([(w - 0.09, d - 0.09, 0.600), (w - 0.09, d - 0.09, 0.5005)], "foam", first=True, uv=6)
    for x in (-0.285, 0.285):
        box((0.120, d - 0.070, 0.010), (x, 0, 0.6645), "paint_red", uv=1.4)
        for s in (-1, 1):
            box((0.120, 0.012, 0.115), (x, s * (d / 2 + 0.001), 0.580), "paint_red", rot("X", s * 5.5), uv=1.4)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box((0.090, 0.040, 0.105), (sx * (w / 2 - 0.028), sy * (d / 2 - 0.008), 0.580), "worn", uv=2, taper=(0.86, 0.86))


# Eje de la bisagra (y, z) y triangulos de la tapa por nivel.
LIDDED = {"military_crate": (CRATE_AXIS, (1180, 430, 90)), "elite_crate": (VAULT_AXIS, (1250, 450, 90))}

kit.setup(SRC, OUT, NAME)
reset()
paints()
limits = [int(n) for n in LIMITS.split(",")]
if NAME in LIDDED:
    axis, share = LIDDED[NAME]
    body, lid = (kit.gather(globals()[f"{NAME}_{part}"]) for part in ("body", "lid"))
    kit.lidded(body, lid, (0, *axis), limits, share, globals()[f"{NAME}_body_far"], globals()[f"{NAME}_lid_far"])
else:
    base, _, last = NAME.rpartition("_")
    WITH_ARG = base in ("card_reader", "security_door") and last in COLORS or base == "pickup"
    make = (lambda suffix: globals()[base + suffix](last)) if WITH_ARG else (lambda suffix: globals()[NAME + suffix]())
    make("")
    obj = join_all()
    for v in obj.data.vertices:
        v.co.z = max(0.0, v.co.z)
    levels(obj, limits[:2])
    kit.far(lambda: make("_far"), limits[2])
    print("TRIS", NAME, triangles(obj), [[round(c, 3) for c in p] for p in kit.bounds(obj)])
export(os.path.join(OUT, f"{NAME}.glb"), colors=False)
