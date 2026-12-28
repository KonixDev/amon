"""Lo que va en la mano. Origen en la empuñadura; frente = +Y de Blender = -Z en el juego; las herramientas, paradas."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Matrix, Vector
import kit
from common import cli, export, join_all, reset, triangles
from kit import X, Y, Z, bind, bolt, box, cyl, flat, handle, lathe, levels, loft, pipe, prism, rot, scan, smooth_path, strap, tube

SRC, OUT, NAME, LIMITS = cli()


def hammer():
    # La cara de golpe va al frente; la cuña, del lado de quien lo empuña.
    scan("cross_pein_hammer", at=(0, 0, 0.09), turn=rot("Z", -90), scale=1.2)


def metal_hatchet():
    scan("wooden_axe_03", at=(0, 0, 0.09), turn=rot("Z", 180), scale=0.92)


def metal_pickaxe():
    scan("picke_dirty_01", at=(0, 0, 0.115), turn=rot("Z", 90), scale=0.76)


def machete():
    scan("machete", at=(0, 0.01, 0.13), turn=rot("Z", 180))


def bolt_rifle():
    scan("bolt_action_rifle_7_62", lambda n: "scope" not in n and "bullet" not in n, at=(0, 0.355, 0.022), turn=rot("Z", 90))


def stone_pickaxe():
    handle("wood", -0.13, 0.43, 0.0165, 1)
    # Piedra larga tallada a golpes: punta adelante, talon corto atras.
    st = []
    for i in range(13):
        t = i / 12
        y = -0.115 + 0.335 * t
        k = max(0.10, math.sin(math.pi * min(1, (t + 0.06) * 1.05 if t < 0.4 else (1.02 - t) * 0.86 + 0.0)) ** 0.8)
        chip = 1 + 0.16 * math.sin(i * 2.4)
        st.append(((0.002 * math.sin(i * 1.7), y, 0.365 - 1.05 * (y - 0.01) ** 2), 0.023 * k * chip, 0.037 * k * (2 - chip)))
    loft(st, "flint", 9, 1.7, 7, 0.9, 0.35, 16)
    top = Vector((0, 0.008, 0.362))
    for s, seed in ((0.8, 1), (-0.8, 2)):
        bind(top, (0, s, 1), 0.031, 0.027, 5, 0.0085, 0.0036, "hide", seed)
    bind((0, 0.006, 0.31), Z, 0.0205, 0.0205, 5, 0.0065, 0.0034, "hide", 3)
    bind((0, 0.008, 0.0), Z, 0.0195, 0.0195, 13, 0.0095, 0.0048, "hide", 4)


def torch():
    handle("wood", -0.16, 0.36, 0.0155, 2, 0.008)
    # Trapo enroscado y quemado hacia la punta.
    def bulge(t):
        return 0.013 + 0.024 * math.sin(math.pi * min(1, 0.10 + t * 0.80)) ** 0.7
    loft([((0, 0.006, 0.27 + 0.185 * i / 9), bulge(i / 9), bulge(i / 9)) for i in range(10)], "burnt", 14, 2.0, 5, 0.8, 0.2)
    turns, steps = 10, 16
    for mat, t0, t1 in (("sack", 0.0, 0.34), ("burnt", 0.33, 1.0)):
        path, radii = [], []
        n = int(turns * steps * (t1 - t0))
        for i in range(n + 1):
            t = t0 + (t1 - t0) * i / n
            a = t * turns * 2 * math.pi
            r = bulge(t) + 0.0015 * math.sin(a * 2.7) + (0.004 * math.sin(a * 0.31))
            path.append((r * math.cos(a), 0.006 + r * math.sin(a), 0.272 + 0.18 * t + 0.0035 * math.sin(a * 1.3)))
            radii.append(0.0098 * (1 + 0.18 * math.sin(a * 1.9)))
        tube(path, radii, mat, 7, 9)
    bind((0, 0.006, 0.262), Z, 0.0205, 0.0205, 5, 0.006, 0.0032, "string", 4)
    bind((0, 0.006, -0.02), Z, 0.0185, 0.0185, 9, 0.0095, 0.0048, "hide", 5)


def spear():
    n = 22
    path = [Vector((0.006 * math.sin(i * 0.5), -0.72 + 1.72 * i / n, 0.006 * math.cos(i * 0.4))) for i in range(n + 1)]
    tube(path, [0.0155 * (1 + 0.07 * math.sin(i * 1.9)) - 0.003 * i / n for i in range(n + 1)], "wood", 12, 2)
    # Hoja de piedra tallada, encajada y atada.
    tip = [((0, 0.95 + 0.28 * t, 0), 0.0095 * w + 0.0015, 0.035 * w + 0.0015) for t, w in
           ((0, 0.42), (0.12, 0.66), (0.25, 0.96), (0.38, 1.0), (0.55, 0.84), (0.72, 0.6), (0.88, 0.32), (1, 0.03))]
    loft(tip, "flint", 8, 1.35, 7, 0.6, 0.3, 14)
    bind((0, 0.985, 0), Y, 0.0165, 0.0155, 8, 0.0075, 0.0036, "hide", 1)
    bind((0, 0, 0), Y, 0.0168, 0.0168, 16, 0.0095, 0.0045, "hide", 2)
    bind((0, 0.42, 0), Y, 0.0162, 0.0162, 4, 0.008, 0.004, "string", 3)


def grip(mat, lean=0.45, ln=0.105, w=0.0165, d=0.024, top=0.03):
    """Empuñadura redondeada, volcada hacia atras."""
    st = []
    for i in range(8):
        t = i / 7
        z = top - (ln + top) * t
        k = 1 - 0.10 * math.sin(math.pi * t) + 0.14 * t
        st.append(((0, -(top - z) * lean + 0.008, z), w * k, d * k))
    loft(st, mat, 16, 2.4, 4, 0.4)


def guard(y0, y1, z, drop, mat="gunmetal"):
    """Guardamonte y gatillo."""
    tube(smooth_path([(0, y0, z), (0, y0 + 0.004, z - drop * 0.75), (0, (y0 + y1) / 2, z - drop), (0, y1 - 0.004, z - drop * 0.7), (0, y1, z)], 5), 0.0026, mat, 6, cap=False)
    mid = y0 + (y1 - y0) * 0.45
    tube(smooth_path([(0, mid, z + 0.004), (0, mid + 0.006, z - drop * 0.35), (0, mid + 0.001, z - drop * 0.75)], 4), 0.0028, mat, 6)


def crossbow():
    # Cureña de una sola tabla, con el canal arriba.
    st = [((0, y, z), w, h) for y, z, w, h in (
        (-0.36, -0.035, 0.018, 0.052), (-0.34, -0.034, 0.021, 0.056), (-0.24, -0.018, 0.020, 0.043), (-0.13, 0.008, 0.018, 0.026),
        (-0.05, 0.022, 0.019, 0.024), (0.04, 0.030, 0.021, 0.026), (0.2, 0.032, 0.020, 0.023), (0.36, 0.034, 0.018, 0.019), (0.42, 0.034, 0.016, 0.016))]
    loft(st, "stock", 18, 3.4, 3, 0.5)
    grip("stock", 0.35, 0.10, 0.015, 0.021, 0.02)
    for s in (-1, 1):
        box((0.006, 0.36, 0.006), (s * 0.0075, 0.21, 0.0555), "gunmetal", bevel=0.0012)
    # Pala de acero de elastico, con la cuerda tensada hasta la nuez.
    limb = [(-0.33, 0.275), (-0.25, 0.335), (-0.14, 0.375), (0, 0.39), (0.14, 0.375), (0.25, 0.335), (0.33, 0.275)]
    path = smooth_path([(x, y, 0.036) for x, y in limb], 4)
    n = len(path) - 1
    loft([(p, 0.0042 + 0.002 * (1 - abs(i / n * 2 - 1)), 0.0165 - 0.0065 * abs(i / n * 2 - 1)) for i, p in enumerate(path)], "gunmetal", 10, 4, 4, 0.3)
    nut = Vector((0, 0.045, 0.061))
    for s in (-1, 1):
        end = Vector((s * 0.326, 0.277, 0.037))
        tube([end, end.lerp(nut, 0.5), nut + X * s * 0.004], 0.0022, "string", 6, 12)
        bind(end, (s * 0.75, -0.65, 0), 0.0065, 0.011, 4, 0.0045, 0.002, "string", 3 + s)
    for s in (-1, 1):
        bind((0, 0.385, 0.036), (s * 0.7, 0.15, 1), 0.027, 0.026, 4, 0.0075, 0.0036, "string", 6 + s)
    cyl((-0.013, 0.045, 0.053), (0.013, 0.045, 0.053), 0.0125, "worn", sides=14, bevel=0.0015)
    # Estribo, mira y gatillo largo.
    tube(smooth_path([(-0.018, 0.415, 0.03), (-0.043, 0.45, 0.026), (-0.04, 0.505, 0.022), (0, 0.52, 0.02), (0.04, 0.505, 0.022), (0.043, 0.45, 0.026), (0.018, 0.415, 0.03)], 4), 0.0045, "rust", 7)
    prism([(-0.03, 0.05), (-0.005, 0.05), (-0.01, 0.085), (-0.016, 0.085)], 0.012, "gunmetal", bevel=0.0012)
    tube(smooth_path([(0, 0.03, 0.01), (0, 0.022, -0.02), (0, -0.01, -0.034), (0, -0.05, -0.036)], 4), 0.0032, "rust", 6)
    for s in (-1, 1):
        box((0.0025, 0.12, 0.022), (s * 0.0205, 0.05, 0.034), "worn", bevel=0.0008)
        for y in (0.0, 0.1):
            bolt((s * 0.022, y, 0.034), (s, 0, 0), 0.0048, "rust")
    # Virote cargado.
    tube([(0, 0.055 + 0.075 * i, 0.0605) for i in range(6)], 0.0042, "wood", 8, 3)
    lathe([(0.0058, 0), (0.0068, 0.012), (0.0045, 0.03), (0, 0.055)], "worn", (0, 0.43, 0.0605), rot("X", -90), 6)
    for k in range(3):
        a = math.radians(90 + 120 * k)
        d = Vector((math.cos(a), 0, math.sin(a)))
        box((0.0012, 0.07, 0.013), Vector((0, 0.11, 0.0605)) + d * 0.0095, "string", Matrix.Rotation(math.pi / 2 - a, 3, "Y"))


def pipe_pistol():
    grip("wood", 0.42, 0.095, 0.0165, 0.0225, 0.035)
    # Taco de madera que lleva el caño de agua atado.
    prism([(-0.055, 0.028), (-0.045, 0.058), (0.13, 0.058), (0.142, 0.05), (0.138, 0.034), (0.03, 0.026), (0.0, 0.014)], 0.034, "wood", bevel=0.0045, segments=2, uv=3)
    pipe((0, -0.03, 0.072), (0, 0.255, 0.072), 0.0135, 0.0098, "rust", 18)
    # Recamara: cupla y tapa roscadas.
    cyl((0, -0.036, 0.072), (0, 0.032, 0.072), 0.0195, "worn", sides=18, bevel=0.002)
    for i in range(5):
        cyl((0, 0.036 + i * 0.0045, 0.072), (0, 0.0385 + i * 0.0045, 0.072), 0.0152, "worn", sides=18)
    lathe([(0, 0), (0.017, 0), (0.0185, 0.003), (0.0185, 0.016), (0, 0.016)], "gunmetal", (0, -0.036, 0.072), rot("X", 90), 6)
    # Percutor: un bulon con resorte.
    cyl((0, -0.075, 0.072), (0, -0.05, 0.072), 0.0052, "worn", sides=8, bevel=0.001)
    cyl((0, -0.083, 0.072), (0, -0.075, 0.072), 0.0105, "rust", sides=6, bevel=0.0015)
    tube([(0.0075 * math.cos(i * 1.05), -0.054 - i * 0.0008, 0.072 + 0.0075 * math.sin(i * 1.05)) for i in range(24)], 0.0011, "worn", 4)
    # Zunchos que abrazan caño y taco.
    hug = [(0.0175, 0.032), (0.0178, 0.055), (0.0142, 0.072), (0.0095, 0.083), (0, 0.0868), (-0.0095, 0.083), (-0.0142, 0.072), (-0.0178, 0.055), (-0.0175, 0.032), (0, 0.0255)]
    for y in (0.078, 0.118):
        strap(hug, y - 0.0065, y + 0.0065, "worn", 0.0014)
        box((0.007, 0.011, 0.009), (0.0195, y, 0.048), "gunmetal", bevel=0.001)
        cyl((0.0195, y, 0.04), (0.0195, y, 0.06), 0.003, "worn", sides=8)
    guard(0.012, 0.066, 0.026, 0.03, "rust")
    for s in (-1, 1):
        bolt((s * 0.0175, -0.018, 0.042), (s, 0, 0), 0.0055, "worn")
    box((0.003, 0.008, 0.01), (0, 0.246, 0.089), "rust", bevel=0.0008)
    bind((0, -0.0185, -0.03), (0, 0.42, 1), 0.0172, 0.0232, 9, 0.0068, 0.0036, "hide", 5)


def stock(mat, y0, z0, y1, z1, w=0.021, h0=0.055, h1=0.022, sides=18):
    """Culata: de la cantonera a la garganta."""
    st = []
    for i in range(12):
        t = i / 11
        s = t * t * (3 - 2 * t)
        st.append(((0, y0 + (y1 - y0) * t, z0 + (z1 - z0) * s), w * (1 - 0.18 * t) * (0.86 if i == 0 else 1), (h0 + (h1 - h0) * s) * (0.95 if i == 0 else 1)))
    loft(st, mat, sides, 2.7, 3, 0.45)


def shotgun():
    stock("stock", -0.33, -0.045, 0.03, 0.022)
    prism([(-0.345, -0.098), (-0.329, -0.097), (-0.325, 0.006), (-0.341, 0.008)], 0.036, "burnt", bevel=0.003)
    # Bascula con llaves a la vista.
    prism([(0.015, 0.0), (0.02, 0.042), (0.05, 0.055), (0.115, 0.057), (0.135, 0.048), (0.135, 0.012), (0.115, 0.004), (0.05, 0.0)], 0.046, "gunmetal", bevel=0.004, segments=2)
    for s in (-1, 1):
        prism([(0.022, 0.008), (0.03, 0.038), (0.1, 0.044), (0.112, 0.02), (0.07, 0.006)], 0.004, "worn", (s * 0.0235, 0, 0), bevel=0.001)
        bolt((s * 0.0252, 0.085, 0.027), (s, 0, 0), 0.0042, "gunmetal", 8)
        prism([(0.035, 0.04), (0.022, 0.066), (0.018, 0.074), (0.032, 0.076), (0.044, 0.062), (0.052, 0.046)], 0.008, "worn", (s * 0.0165, 0, 0), bevel=0.0015)
        pipe((s * 0.0128, 0.13, 0.036), (s * 0.0128, 0.69, 0.036), 0.0125, 0.0096, "gunmetal", 18, 5, 0.05)
    box((0.007, 0.545, 0.004), (0, 0.41, 0.0465), "gunmetal", bevel=0.001)
    lathe([(0.0028, 0), (0.0028, 0.002), (0, 0.0045)], "brass", (0, 0.675, 0.048), None, 8)
    # Chimaza, con refuerzo de tiento.
    loft([((0, y, z), w, h) for y, z, w, h in ((0.137, 0.014, 0.021, 0.016), (0.18, 0.012, 0.0235, 0.019), (0.3, 0.014, 0.0235, 0.0175), (0.37, 0.018, 0.02, 0.0135), (0.385, 0.021, 0.014, 0.009))], "stock", 16, 2.6, 3, 0.4)
    bind((0, 0.35, 0.027), Y, 0.0285, 0.0235, 5, 0.007, 0.0032, "string", 2)
    for y in (0.56,):
        box((0.053, 0.013, 0.008), (0, y, 0.024), "worn", bevel=0.0015)
    guard(0.03, 0.098, 0.004, 0.032)
    tube(smooth_path([(0, 0.076, 0.006), (0, 0.081, -0.008), (0, 0.077, -0.02)], 4), 0.0026, "gunmetal", 6)
    box((0.008, 0.03, 0.005), (0, 0.045, 0.059), "worn", bevel=0.0015)


def smg():
    grip("stock", 0.32, 0.105, 0.0155, 0.0225, 0.03)
    # Cajon de chapa doblada y tapa redonda.
    prism([(-0.085, 0.026), (-0.085, 0.052), (0.2, 0.052), (0.2, 0.03), (0.13, 0.018), (0.02, 0.018), (-0.03, 0.024)], 0.034, "gunmetal", bevel=0.003, segments=2)
    cyl((0, -0.092, 0.056), (0, 0.205, 0.056), 0.0195, "gunmetal", sides=22, bevel=0.002)
    lathe([(0, 0), (0.016, 0), (0.0205, 0.004), (0.0205, 0.02), (0, 0.02)], "worn", (0, -0.112, 0.056), rot("X", -90), 20)
    # Camisa del caño con aletas y boca.
    pipe((0, 0.2, 0.056), (0, 0.385, 0.056), 0.0085, 0.0052, "gunmetal", 16)
    cyl((0, 0.205, 0.056), (0, 0.222, 0.056), 0.0175, "worn", sides=18, bevel=0.0015)
    for i in range(8):
        cyl((0, 0.231 + i * 0.0115, 0.056), (0, 0.2365 + i * 0.0115, 0.056), 0.0158, "gunmetal", sides=16, bevel=0.0008)
    lathe([(0.0085, 0), (0.0125, 0.003), (0.0125, 0.03), (0.0105, 0.034), (0.0085, 0.034)], "worn", (0, 0.35, 0.056), rot("X", -90), 14)
    # Ventana, cerrojo y manija.
    flat("bore", (0.012, 0.011, 0.010), 0.95)
    box((0.004, 0.062, 0.015), (0.0178, 0.1, 0.06), "bore", bevel=0.0008)
    box((0.004, 0.034, 0.011), (0.0187, 0.088, 0.06), "worn", bevel=0.0012)
    cyl((0.018, 0.128, 0.068), (0.043, 0.132, 0.074), 0.0045, "worn", sides=10, bevel=0.001)
    cyl((0.038, 0.1312, 0.0728), (0.05, 0.1335, 0.0758), 0.0075, "worn", sides=12, bevel=0.0015)
    # Cargador recto, un poco volcado, con nervaduras.
    lean = rot("X", 7)
    box((0.026, 0.044, 0.05), (0, 0.12, 0.004), "gunmetal", lean, 0.003)
    box((0.0205, 0.035, 0.2), (0, 0.133, -0.095), "worn", lean, 0.0025)
    for k in range(3):
        box((0.0225, 0.028, 0.0035), (0, 0.131 + 0.0045 * k, -0.075 - 0.037 * k), "worn", lean, 0.001)
    box((0.0235, 0.039, 0.007), (0, 0.1455, -0.197), "gunmetal", lean, 0.002)
    # Guardamano de madera y culata de caño.
    loft([((0, y, z), w, h) for y, z, w, h in ((0.163, 0.03, 0.017, 0.012), (0.175, 0.026, 0.0195, 0.0165), (0.25, 0.028, 0.0195, 0.0155), (0.312, 0.034, 0.0165, 0.0115), (0.32, 0.036, 0.012, 0.008))], "stock", 14, 2.6, 4, 0.4)
    for s in (-1, 1):
        tube(smooth_path([(s * 0.019, -0.03, 0.036), (s * 0.02, -0.1, 0.034), (s * 0.02, -0.25, 0.022), (s * 0.018, -0.29, 0.016), (s * 0.014, -0.298, -0.02), (s * 0.012, -0.302, -0.062)], 5), 0.0048, "gunmetal", 8)
        bolt((s * 0.0225, -0.03, 0.036), (s, 0, 0), 0.0065, "worn", 8)
    box((0.036, 0.012, 0.11), (0, -0.302, -0.022), "gunmetal", rot("X", -4), 0.004)
    bind((0, -0.19, 0.026), Y, 0.0255, 0.0085, 14, 0.0064, 0.0036, "hide", 3)
    guard(0.012, 0.082, 0.018, 0.033)
    prism([(-0.075, 0.074), (-0.055, 0.074), (-0.06, 0.089), (-0.07, 0.089)], 0.016, "worn", bevel=0.0015)
    prism([(0.352, 0.066), (0.372, 0.066), (0.366, 0.09), (0.361, 0.09)], 0.004, "worn", bevel=0.0008)


def assault_rifle():
    """Fusil automatico de chapa y madera: cajon estampado, cargador curvo, tubo de gases arriba y culata maciza."""
    flat("bore", (0.012, 0.011, 0.010), 0.95)
    grip("stock", 0.36, 0.105, 0.0170, 0.0265, 0.022)
    # Cajon y tapa, con nervaduras.
    prism([(-0.105, 0.020), (-0.105, 0.066), (0.205, 0.066), (0.205, 0.026), (0.190, 0.016), (-0.060, 0.012)], 0.040, "gunmetal", bevel=0.003, segments=2)
    loft([((0, y, 0.066), w, h) for y, w, h in ((-0.106, 0.012, 0.010), (-0.098, 0.0185, 0.0175), (-0.02, 0.0190, 0.0190), (0.10, 0.0190, 0.0190), (0.150, 0.0180, 0.0175), (0.156, 0.0150, 0.0140))], "gunmetal", 20, 2.5, 4, 0.4)
    for y in (-0.055, -0.015, 0.025):
        strap([(0.0193 * math.cos(a), 0.066 + 0.0194 * math.sin(a)) for a in [math.pi * k / 10 for k in range(11)]], y - 0.004, y + 0.004, "gunmetal", 0.0013)
    for s in (-1, 1):
        prism([(-0.040, 0.026), (-0.040, 0.034), (0.050, 0.034), (0.062, 0.030), (0.050, 0.026)], 0.002, "worn", (s * 0.0206, 0, 0), bevel=0.0006)
        for y, z in ((-0.088, 0.036), (0.078, 0.024), (0.186, 0.036), (0.186, 0.056), (-0.030, 0.050)):
            bolt((s * 0.0202, y, z), (s, 0, 0), 0.0042, "worn", 8)
    # Ventana con el cerrojo adentro y la manija, a la derecha.
    box((0.004, 0.078, 0.017), (0.0192, 0.098, 0.066), "bore", bevel=0.0008)
    cyl((0.0165, 0.066, 0.066), (0.0165, 0.128, 0.066), 0.0062, "worn", sides=10, bevel=0.001)
    cyl((0.018, 0.132, 0.068), (0.043, 0.136, 0.072), 0.0046, "worn", sides=10, bevel=0.001)
    cyl((0.039, 0.1354, 0.0713), (0.052, 0.1375, 0.0735), 0.0075, "worn", sides=12, bevel=0.0018)
    # Selector: una paleta larga.
    prism([(-0.030, 0.040), (0.050, 0.047), (0.056, 0.052), (0.050, 0.055), (-0.034, 0.050)], 0.003, "worn", (0.0225, 0, 0), bevel=0.0008)
    cyl((0.020, -0.030, 0.045), (0.026, -0.030, 0.045), 0.0072, "worn", sides=12, bevel=0.001)
    # Cargador curvo de chapa, con nervaduras y piso.
    rows = [(0.128, 0.020, 2), (0.131, -0.018, 7), (0.137, -0.055, 13), (0.147, -0.091, 19), (0.161, -0.125, 25), (0.178, -0.156, 31)]
    for (y0, z0, a0), (y1, z1, a1) in zip(rows, rows[1:]):
        a = (a0 + a1) / 2
        box((0.0235, 0.058, 0.0405), (0, (y0 + y1) / 2, (z0 + z1) / 2), "gunmetal", rot("X", a), 0.0022)
        box((0.0258, 0.010, 0.0385), (0, (y0 + y1) / 2 - 0.010, (z0 + z1) / 2), "gunmetal", rot("X", a), 0.0016)
        box((0.0258, 0.010, 0.0385), (0, (y0 + y1) / 2 + 0.012, (z0 + z1) / 2), "gunmetal", rot("X", a), 0.0016)
    box((0.0285, 0.064, 0.0075), (0, 0.1805, -0.1605), "worn", rot("X", 32), 0.002)
    box((0.032, 0.074, 0.018), (0, 0.128, 0.016), "gunmetal", bevel=0.003)
    prism([(0.086, 0.016), (0.080, -0.016), (0.085, -0.019), (0.092, 0.012)], 0.010, "gunmetal", bevel=0.001)
    # Guardamano de madera en dos mitades, con ranuras de aire y sus zunchos.
    loft([((0, y, z), w, h) for y, z, w, h in ((0.207, 0.043, 0.0190, 0.0150), (0.216, 0.041, 0.0235, 0.0205), (0.290, 0.042, 0.0240, 0.0200), (0.372, 0.046, 0.0210, 0.0165), (0.382, 0.048, 0.0165, 0.0125))], "stock", 16, 2.7, 3.2, 0.42)
    loft([((0, y, z), w, h) for y, z, w, h in ((0.210, 0.080, 0.0130, 0.0090), (0.220, 0.081, 0.0170, 0.0135), (0.300, 0.081, 0.0170, 0.0130), (0.352, 0.081, 0.0150, 0.0110), (0.360, 0.081, 0.0120, 0.0085))], "stock", 14, 2.6, 3.2, 0.4)
    for s in (-1, 1):
        for y in (0.250, 0.290, 0.330):
            box((0.004, 0.026, 0.0065), (s * 0.0232, y, 0.0485), "bore", bevel=0.0008)
    box((0.044, 0.010, 0.054), (0, 0.206, 0.052), "gunmetal", bevel=0.003)
    box((0.038, 0.011, 0.046), (0, 0.388, 0.052), "gunmetal", bevel=0.003)
    # Caño, tubo de gases, toma y freno de boca.
    pipe((0, 0.19, 0.056), (0, 0.600, 0.056), 0.0082, 0.0050, "gunmetal", 16)
    cyl((0, 0.350, 0.083), (0, 0.470, 0.083), 0.0072, "gunmetal", sides=12)
    prism([(0.450, 0.046), (0.450, 0.070), (0.462, 0.092), (0.484, 0.092), (0.490, 0.070), (0.490, 0.046)], 0.022, "gunmetal", bevel=0.003)
    lathe([(0.0082, 0), (0.0128, 0.002), (0.0128, 0.040), (0.0112, 0.046), (0.0062, 0.046)], "worn", (0, 0.578, 0.056), rot("X", -90), 16)
    for s in (-1, 1):
        for y in (0.590, 0.605):
            box((0.004, 0.0065, 0.010), (s * 0.0118, y, 0.056), "bore", bevel=0.0005)
    cyl((0, 0.395, 0.0335), (0, 0.560, 0.0405), 0.0030, "worn", sides=8)
    # Guion con orejas, y alza de abertura sobre la tapa.
    box((0.020, 0.024, 0.030), (0, 0.540, 0.069), "gunmetal", bevel=0.003)
    for s in (-1, 1):
        prism([(0.530, 0.082), (0.550, 0.082), (0.547, 0.112), (0.533, 0.112)], 0.0024, "gunmetal", (s * 0.0095, 0, 0), bevel=0.0006)
    cyl((0, 0.540, 0.080), (0, 0.540, 0.1055), 0.0016, "worn", sides=8)
    box((0.024, 0.030, 0.012), (0, 0.172, 0.087), "gunmetal", bevel=0.002)
    box((0.020, 0.020, 0.010), (0, 0.000, 0.088), "gunmetal", bevel=0.002)
    for s in (-1, 1):
        box((0.0055, 0.006, 0.0165), (s * 0.0066, 0.000, 0.0985), "gunmetal", bevel=0.0008)
    box((0.019, 0.006, 0.0045), (0, 0.000, 0.0925), "gunmetal", bevel=0.0008)
    # Culata maciza con cantonera, y la correa de cinta que le dieron de vuelta.
    stock("stock", -0.335, -0.012, -0.092, 0.040, 0.0205, 0.058, 0.021)
    prism([(-0.349, -0.068), (-0.334, -0.068), (-0.331, 0.044), (-0.345, 0.046)], 0.037, "burnt", bevel=0.003)
    box((0.036, 0.020, 0.046), (0, -0.100, 0.040), "gunmetal", bevel=0.003)
    bind((0, -0.215, 0.012), Y, 0.0212, 0.0440, 5, 0.0075, 0.0034, "burnt", 4)
    guard(0.018, 0.088, 0.013, 0.032)


def iodine():
    """Frasco marron de pastillas, parado: tapa blanca estriada y etiqueta con franja; sin nada escrito."""
    flat("amber", (0.20, 0.075, 0.018), 0.22)
    flat("cap", (0.66, 0.65, 0.60), 0.5)
    flat("label", (0.62, 0.58, 0.46), 0.8)
    flat("label_band", (0.60, 0.33, 0.03), 0.7)
    flat("label_ink", (0.045, 0.040, 0.035), 0.8)
    lathe([(0, 0), (0.0225, 0), (0.0245, 0.002), (0.0245, 0.054), (0.0225, 0.0600), (0.0165, 0.0645), (0.0165, 0.068)], "amber", sides=28)
    lathe([(0.0195, 0.0655), (0.0198, 0.0670), (0.0198, 0.0815), (0.0180, 0.0835), (0, 0.0840)], "cap", sides=28)
    for k in range(20):
        a = k * math.pi / 10
        box((0.0024, 0.0016, 0.0125), (0.0199 * math.cos(a), 0.0199 * math.sin(a), 0.0740), "cap", rot("Z", math.degrees(a) + 90))
    lathe([(0.0246, 0.0100), (0.0250, 0.0102), (0.0250, 0.0478), (0.0246, 0.0480)], "label", sides=28)
    lathe([(0.0250, 0.0100), (0.0253, 0.0102), (0.0253, 0.0178), (0.0250, 0.0180)], "label_band", sides=28)
    # Trebol de radiacion tachado por la etiqueta: tres aspas y un punto, al frente.
    def on_label(r0, r1, a0, a1):
        import bmesh
        for side in (0, math.pi):
            bm = bmesh.new()
            rows = []
            for r in (r0, (r0 + r1) / 2, r1):
                row = []
                for i in range(5):
                    a = a0 + (a1 - a0) * i / 4
                    u, v = r * math.cos(a), r * math.sin(a)
                    t = u / 0.0252 + side + math.pi / 2
                    row.append(bm.verts.new((0.02525 * math.cos(t), 0.02525 * math.sin(t), 0.0330 + v)))
                rows.append(row)
            for p, q in zip(rows, rows[1:]):
                for i in range(4):
                    bm.faces.new((p[i], p[i + 1], q[i + 1], q[i]))
            bm.normal_update()
            if bm.faces[:][0].normal.dot(Vector((math.cos(side + math.pi / 2), math.sin(side + math.pi / 2), 0))) < 0:
                bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
            kit.finish(bm, "label_ink", (0, 0, 0), None, 4)
    for k in range(3):
        on_label(0.0032, 0.0098, math.radians(60 + 120 * k), math.radians(120 + 120 * k))
        on_label(0.0004, 0.0021, math.radians(120 * k), math.radians(120 * k + 120))


# --- Solo para dibujar su ícono: no se copian a assets/.

def tin(food, soot=False):
    """Lata de conserva abierta, con la tapa doblada y la etiqueta gastada. El origen, en el medio: va en la mano."""
    r, h = 0.036, 0.100
    ribs = [(r - (0.0014 if i % 2 else 0), 0.018 + i * 0.0085) for i in range(9)]
    lathe([(0, 0.002), (r - 0.002, 0.002), (r + 0.0016, 0), (r + 0.0016, 0.0035), (r, 0.0045)] + ribs + [(r, h - 0.006), (r + 0.0016, h - 0.004), (r + 0.0016, h), (r - 0.0012, h), (r - 0.002, h - 0.004), (r - 0.002, h - 0.022)], "ingot", (0, 0, -h / 2), None, 32, 7)
    lathe([(r + 0.0004, 0.022), (r + 0.0010, 0.0225), (r + 0.0010, 0.0775), (r + 0.0004, 0.078)], "burnt" if soot else "label", (0, 0, -h / 2), None, 32, 9)
    if not soot:
        lathe([(r + 0.0011, 0.040), (r + 0.0014, 0.0405), (r + 0.0014, 0.0595), (r + 0.0011, 0.060)], "sack", (0, 0, -h / 2), None, 32, 9)
    # Guiso: una superficie con trozos.
    flat("broth", (0.20, 0.060, 0.018) if soot else (0.24, 0.10, 0.035), 0.25 if soot else 0.4)
    flat("bean", food, 0.45)
    lathe([(r - 0.002, h - 0.020), (r * 0.5, h - 0.0185), (0, h - 0.018)], "broth", (0, 0, -h / 2), None, 32, 6)
    for i in range(17):
        a, d = i * 2.4, (r - 0.008) * math.sqrt((i + 0.5) / 17)
        at = Vector((math.cos(a) * d, math.sin(a) * d, h / 2 - 0.0185))
        loft([(at + rot("Z", i * 71) @ Vector((x, 0, 0)), w, w * 0.8) for x, w in ((-0.0062, 0.0014), (-0.0045, 0.0036), (0, 0.0046), (0.0045, 0.0036), (0.0062, 0.0014))], "bean", 8, 2.0, 6)
    # La tapa, apenas agarrada de un lado.
    turn = rot("X", -68)
    lathe([(0, 0), (r * 0.80, 0), (r * 0.82, 0.0010), (r * 0.94, 0.0008), (r * 0.955, 0.0016), (r * 0.94, 0.0020), (0, 0.0012)], "ingot", Vector((0, r * 0.93, h / 2)) + turn @ Vector((0, r * 0.93, 0)), turn, 32, 7)


def can():
    flat("label", (0.33, 0.055, 0.030), 0.7)
    tin((0.42, 0.20, 0.075))


def hot_can():
    tin((0.55, 0.25, 0.09), True)
    # Vapor quieto: dos hilos claros que se leen a 48 px.
    flat("steam", (0.86, 0.88, 0.88), 1.0)
    for s in (-1, 1):
        tube(smooth_path([(s * 0.012, 0.004 * s, 0.058), (s * 0.020, 0, 0.078), (s * 0.006, 0, 0.096), (s * 0.018, 0, 0.118)], 5), [0.0020, 0.0026, 0.0030, 0.0032, 0.0034, 0.0034, 0.0034, 0.0032, 0.0030, 0.0028, 0.0025, 0.0021, 0.0017, 0.0012, 0.0008, 0.0004], "steam", 7)


def spud(mat, at, turn, size, seed):
    """Papa: un bulto alargado con ojos."""
    import bmesh
    from mathutils import noise
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1)
    eyes = [Vector((math.cos(i * 2.4 + seed) * 0.85, math.sin(i * 2.4 + seed) * 0.8, -0.7 + i * 0.24)).normalized() for i in range(7)]
    for v in bm.verts:
        n = v.co.normalized()
        k = 1 + 0.13 * noise.noise(n * 1.3 + Vector((seed, 0, 0))) + 0.025 * noise.noise(n * 5 + Vector((0, seed, 0)))
        for e in eyes:
            d = (n - e).length
            k -= 0.055 * math.exp(-(d / 0.13) ** 2)
        v.co = Vector((n.x * 0.030, n.y * 0.026, n.z * 0.042)) * k * size
    kit.finish(bm, mat, at, turn, 9, angle=80)


def potato():
    spud("tuber", (0, 0, 0), rot("X", 18), 1.05, 3)


def roast_potato():
    """Asada al rescoldo: cáscara quemada y partida, con la pulpa a la vista."""
    flat("pulp", (0.62, 0.38, 0.10), 0.75)
    spud("char", (0, 0, 0), rot("X", 18), 1.05, 3)
    split = [Vector((0.004 * math.sin(i * 1.9), -0.0292 + 0.012 * abs(i / 8 - 0.5) ** 2 * 4, -0.026 + 0.052 * i / 8)) for i in range(9)]
    tube([rot("X", 18) @ p for p in split], [0.002, 0.0055, 0.0075, 0.0086, 0.0088, 0.0084, 0.0074, 0.0052, 0.002], "pulp", 8)


def cut(lean, rim):
    """Bife con su borde de grasa y el hueso, parado en la mano como quien lo ofrece."""
    flat("bone", (0.62, 0.50, 0.36), 0.7)
    N, turn = 40, rot("X", 8)
    line = lambda a, k: Vector((math.cos(a) * 0.060 * k * (1 + 0.14 * math.cos(a - 0.5) + 0.13 * math.cos(2 * a + 0.9)), math.sin(a) * 0.043 * k * (1 + 0.14 * math.cos(a - 0.5) + 0.13 * math.cos(2 * a + 0.9)), 0))
    for mat, rows in ((rim, ((0.0, -0.011), (0.88, -0.011), (0.98, -0.008), (1.0, 0.0), (0.98, 0.007), (0.88, 0.0095))), (lean, ((0.93, 0.007), (0.92, 0.0115), (0.80, 0.0135), (0.45, 0.0140), (0.0, 0.0140)))):
        b = kit.Builder()
        rings = [[b.vert(turn @ (line(2 * math.pi * i / N, k) + Vector((0, 0, z + 0.0016 * math.sin(4 * math.pi * i / N + k)))), (line(2 * math.pi * i / N, k).x * 9, line(2 * math.pi * i / N, k).y * 9 + z * 9), line(2 * math.pi * i / N, 1) * (1 if 0.85 < k else 0.2) + Vector((0, 0, 0.05 if z > 0 else -0.05))) for i in range(N + 1)] for k, z in rows]
        b.grid(rings, 0)
        b.face_outwards(0)
        kit.from_builder(b, [mat], 50)
    at = turn @ (line(2.75, 0.55) + Vector((0, 0, 0.0135)))
    tube([at + Vector((math.cos(i / 14 * 2 * math.pi) * 0.0085, math.sin(i / 14 * 2 * math.pi) * 0.0070, 0)) for i in range(15)], 0.0030, "bone", 7, cap=False)


def raw_meat():
    cut("flesh", "tallow")


def roast_meat():
    cut("roast", "crust")
    flat("grill", (0.012, 0.008, 0.006), 0.8)
    for k in range(4):
        x = -0.034 + k * 0.021
        box((0.0042, 0.050 - abs(x) * 0.35, 0.0022), rot("X", 8) @ Vector((x, 0, 0.0143)), "grill", rot("X", 8) @ rot("Z", 18), 0.0008, 6)


def berries():
    """Un puñado sobre una hoja."""
    flat("berry", (0.10, 0.012, 0.055), 0.28)
    flat("leaf", (0.075, 0.13, 0.03), 0.6)
    import bmesh
    from mathutils import noise
    for k, (turn, size) in enumerate(((20, 1.0), (150, 0.92), (262, 0.85))):
        b = kit.Builder()
        rows = []
        for i in range(9):
            t = i / 8
            half = 0.030 * size * math.sin(math.pi * min(1, t * 0.94 + 0.04)) ** 0.8
            rows.append([b.vert(rot("Z", turn) @ Vector((half * s, 0.010 + 0.075 * size * t, -0.022 + 0.030 * t * t + 0.008 * abs(s) + 0.002 * math.sin(s * 9 + t * 20))), (s * 0.5, t), (0, 0, 1)) for s in (-1, -0.5, 0, 0.5, 1)])
        b.grid(rows, 0)
        under = [[b.vert(Vector(b.verts[i]) - Vector((0, 0, 0.0015)), b.uvs[i], (0, 0, -1)) for i in row] for row in rows]
        b.grid(under, 0)
        b.face_outwards(0)
        kit.from_builder(b, ["leaf"], 80)
    for i in range(15):
        t = i / 15
        a, d = i * 2.4, 0.030 * math.sqrt(1 - t * 0.95)
        at = (math.cos(a) * d, math.sin(a) * d, -0.012 + 0.030 * t)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=3, radius=0.0108 + 0.0012 * math.sin(i * 4.1))
        for v in bm.verts:
            v.co *= 1 + 0.03 * noise.noise(v.co * 160 + Vector((i, 0, 0)))
        kit.finish(bm, "berry", at, rot("Z", i * 50), 5, angle=80)
        lathe([(0.0030, 0), (0.0036, 0.0010), (0.0012, 0.0006), (0, 0.0002)], "leaf", Vector(at) + Vector((0, 0, 0.0104)), None, 6, 5)


def canteen():
    """Cantimplora de lata forrada en tela, con correa de cuero."""
    loft([((0, 0, z), w, d) for z, w, d in ((-0.092, 0.020, 0.012), (-0.089, 0.046, 0.024), (-0.078, 0.064, 0.031), (-0.050, 0.079, 0.036), (-0.010, 0.084, 0.038), (0.026, 0.076, 0.036), (0.050, 0.056, 0.031), (0.062, 0.032, 0.024), (0.066, 0.018, 0.017))], "blanket", 28, 2.3, 7, 1.4, 0.03, 70)
    lathe([(0.018, 0.060), (0.0165, 0.066), (0.0165, 0.078), (0.0185, 0.080), (0.0185, 0.083)], "ingot", (0, 0, 0), None, 24, 8)
    lathe([(0.0205, 0.082), (0.0215, 0.084), (0.0215, 0.099), (0.019, 0.102), (0, 0.1025)], "worn", (0, 0, 0), None, 20, 8, 30)
    # Costura del forro y correa que la abraza.
    for k in (-1, 1):
        tube(smooth_path([(x, k * y, z) for x, y, z in ((-0.050, 0.030, 0.045), (-0.020, 0.0385, 0.010), (0.0, 0.0395, -0.020), (0.020, 0.0385, -0.050), (0.030, 0.033, -0.078))], 5), 0.0016, "string", 6)
    path = smooth_path([(-0.087, 0, -0.030), (-0.092, 0, 0.010), (-0.080, 0, 0.050), (-0.050, 0.002, 0.086), (0.0, 0.006, 0.128), (0.050, 0.002, 0.086), (0.080, 0, 0.050), (0.092, 0, 0.010), (0.087, 0, -0.030)], 5)
    tube(path, [lambda a: 0.0065 * abs(math.sin(a)) + 0.0020] * len(path), "hide", 8, 5)
    for s in (-1, 1):
        box((0.010, 0.022, 0.016), (s * 0.086, 0, -0.030), "worn", None, 0.002, 6)


def icon_shell():
    for i, (x, y, tilt, turn) in enumerate(((0, 0, 0, 0.4), (0.032, 0.014, 0, 2.0), (-0.03, 0.02, 0, 3.3), (0.008, -0.045, 90, 0.5))):
        t = (rot("Z", 28) @ rot("Y", tilt)) if tilt else rot("Z", math.degrees(turn))
        at = (x - 0.03, y, 0.0115) if tilt else (x, y, 0)
        lathe([(0, 0), (0.0125, 0), (0.0125, 0.003), (0.0112, 0.004), (0.0112, 0.022), (0.0108, 0.0225)], "brass", at, t, 24, 9)
        lathe([(0.0108, 0.0215), (0.0108, 0.066), (0.0098, 0.069), (0.0075, 0.0695), (0.0062, 0.0665), (0, 0.0662)], "red", at, t, 24, 9)


def icon_ammo_762():
    for i, (x, y, tilt) in enumerate(((0, 0, 0), (0.0165, 0.006, 0), (-0.0165, 0.008, 0), (0.002, 0.018, 0), (-0.012, -0.022, 90))):
        t = (rot("Z", 24) @ rot("Y", tilt)) if tilt else rot("Z", i * 70)
        at = (x - 0.02, y, 0.0062) if tilt else (x, y, 0)
        lathe([(0, 0), (0.0066, 0), (0.0068, 0.0012), (0.0055, 0.002), (0.0062, 0.0035), (0.0058, 0.036), (0.0043, 0.0425), (0.0043, 0.05)], "brass", at, t, 20, 12)
        lathe([(0.0039, 0.049), (0.0039, 0.058), (0.003, 0.066), (0.0014, 0.0735), (0, 0.075)], "copper", at, t, 20, 12)


def icon_syringe():
    flat("glass", (0.62, 0.70, 0.70), 0.12)
    flat("serum", (0.62, 0.20, 0.10), 0.25)
    lathe([(0, 0), (0.011, 0), (0.011, 0.028)], "serum", (0, 0, 0.006), None, 24)
    lathe([(0.011, 0.028), (0.011, 0.062)], "glass", (0, 0, 0.006), None, 24)
    lathe([(0.0035, -0.016), (0.0045, -0.008), (0.0125, -0.002), (0.0125, 0.008), (0.0112, 0.009)], "worn", (0, 0, 0), None, 24)
    lathe([(0.0112, 0.066), (0.0128, 0.067), (0.0128, 0.076), (0.004, 0.077), (0.0035, 0.106)], "worn", (0, 0, 0), None, 24)
    for k in range(5):
        lathe([(0.0112, 0), (0.0116, 0.0004), (0.0112, 0.0008)], "bore", (0, 0, 0.022 + k * 0.009), None, 24)
    lathe([(0, 0), (0.012, 0), (0.013, 0.0015), (0.013, 0.004), (0, 0.005)], "worn", (0, 0, 0.105), None, 24)
    cyl((0, 0, -0.056), (0, 0, -0.015), 0.0011, "worn", 0.0016, 10)
    for s in (-1, 1):
        tube([(s * (0.014 + 0.0085) + 0.0085 * math.cos(i / 14 * 2 * math.pi), 0, 0.0705 + 0.0085 * math.sin(i / 14 * 2 * math.pi)) for i in range(15)], 0.0022, "worn", 8, cap=False)
    flat("bore", (0.02, 0.02, 0.02), 0.9)


def icon_medkit():
    scan("medical_box")


def bars(mat, seed):
    """Lingotes chicos apilados: metal limpio, distinto de la chatarra."""
    for i, (x, y, z, a) in enumerate(((-0.05, 0, 0, 3), (0.05, 0.004, 0, -4), (0.0, 0.0, 0.034, 88), (0.002, 0.052, 0.034, 94), (-0.02, 0.02, 0.068, 24))):
        box((0.085, 0.2, 0.032), (x, y, z + 0.016), mat, rot("Z", a), 0.004, 5, 0.0015, (0.74, 0.88))


def icon_metal():
    bars("ingot", 1)


def heap(mat, r, h, grain=0.0, seed=0.0, rings=20, sides=48):
    """Montoncito de polvo, con terrones."""
    from mathutils import noise
    prof = [(r * (1 - i / rings), h * (1 - (1 - i / rings) ** 1.5) ** 1.1) for i in range(rings + 1)]
    obj = lathe(prof, mat, sides=sides, uv=6, angle=80)
    for v in obj.data.vertices:
        p = v.co * (1 / r)
        k = noise.noise(Vector((p.x * 2 + seed, p.y * 2, 1))) * 0.16 + noise.noise(Vector((p.x * 7, p.y * 7, seed))) * 0.05
        v.co.x *= 1 + k * 0.8
        v.co.y *= 1 + k * 0.8
        v.co.z *= 1 + k * 1.4
        v.co.z += grain * noise.noise(Vector((p.x * 19, p.y * 19, seed + 3)))
    kit.shade(obj, 80)


def lumps(mat, count, r, spread, high, seed, jag=0.5):
    """Trozos irregulares amontonados."""
    import bmesh
    from mathutils import noise
    for i in range(count):
        t = i / count
        a = i * 2.4 + seed
        d = spread * math.sqrt(1 - t) * (0.55 + 0.45 * ((i * 7) % 5) / 4)
        size = r * (0.75 + 0.5 * ((i * 13) % 7) / 6)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1)
        for v in bm.verts:
            n = v.co.copy()
            k = 1 + jag * noise.noise(n * 0.9 + Vector((i * 3.1, seed, 0))) + jag * 0.35 * noise.cell(n * 2.1 + Vector((0, i, seed)))
            v.co = Vector((n.x * size * k * 1.15, n.y * size * k * 0.9, n.z * size * k * 0.8))
        kit.finish(bm, mat, (d * math.cos(a), d * math.sin(a), r * 0.6 + high * t), rot("Z", i * 77) @ rot("X", i * 41), 5, angle=26)


def icon_sulfur_powder():
    heap("sulfur", 0.12, 0.07, 0.003, 2)
    lumps("sulfur", 7, 0.012, 0.125, 0.0, 4)


def icon_gunpowder():
    """En una lata abierta: suelta se confunde con piedra molida."""
    heap("powder", 0.107, 0.05, 0.005, 7)
    for v in kit.bpy.context.scene.objects[-1].data.vertices:
        v.co.z += 0.062
    lathe([(0, 0), (0.108, 0), (0.112, 0.004), (0.114, 0.075), (0.118, 0.078), (0.118, 0.083), (0.110, 0.083), (0.108, 0.076), (0.107, 0.05)], "worn", sides=40, uv=5)
    for z in (0.02, 0.055):
        lathe([(0.1125, 0), (0.1165, 0.003), (0.1125, 0.006)], "worn", (0, 0, z), None, 40, 5)
    lumps("powder", 12, 0.0055, 0.15, 0.0, 1)


def icon_charcoal():
    lumps("coal", 15, 0.036, 0.085, 0.085, 2, 0.75)


# --- Curarse: las piezas que se mueven quedan como islas sueltas, y `gun_parts.blood` las separa por su caja. ----------------

# La jeringa: metros por unidad del original, y a que altura del original estan los aros de los dedos.
SYRINGE, RINGS = 0.0068, 2.75
# Cuanto mas afuera arranca el embolo (en unidades del original): con la ventana llena.
DRAWN = 1.2


def syringe():
    """Acostada, con la aguja para adelante y el origen entre los aros. El embolo arranca afuera y la ventana, llena."""
    way = rot("X", 90)
    barrel = scan("syringe", lambda n: "base" in n)
    # Los vidrios son cuatro laminas opacas para este juego: se sacan, y por la ventana se ve el liquido.
    drop_panes(barrel)
    pump, dose = scan("syringe", lambda n: "pump" in n), scan("syringe", lambda n: "liquid" in n)
    kit.place(pump, (0, 0, DRAWN))
    lo, hi = kit.bounds(dose)
    for v in dose.data.vertices:
        v.co.z = lo.z + (v.co.z - lo.z) * (hi.z - lo.z + DRAWN) / (hi.z - lo.z)
    for obj in (barrel, pump, dose):
        kit.place(obj, (0, RINGS * SYRINGE, 0), way, SYRINGE)


def drop_panes(obj):
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    seen, panes = set(), []
    for first in bm.verts:
        if first in seen:
            continue
        island, todo = [], [first]
        seen.add(first)
        while todo:
            v = todo.pop()
            island.append(v)
            for e in v.link_edges:
                w = e.other_vert(v)
                if w not in seen:
                    seen.add(w)
                    todo.append(w)
        lo, hi = min(v.co.z for v in island), max(v.co.z for v in island)
        if abs(lo + 5.125) < 0.02 and abs(hi - 0.2212) < 0.02:
            panes += island
    if len(panes) != 80:
        raise RuntimeError(f"Los vidrios de la jeringa eran 80 puntos y son {len(panes)}")
    bmesh.ops.delete(bm, geom=panes, context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()


def roll(at, turn, scale):
    """El rollo de venda; el original es de doce lados y se nota de cerca."""
    import bpy
    obj = scan("bandage_roll")
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=1e-5)
    bpy.ops.mesh.tris_convert_to_quads()
    bpy.ops.object.mode_set(mode="OBJECT")
    mod = obj.modifiers.new("round", "SUBSURF")
    mod.levels = 1
    bpy.ops.object.modifier_apply(modifier="round")
    kit.shade(obj, 50)
    return kit.place(obj, at, turn, scale)


def bandage():
    """El eje del rollo va de costado (X) y la punta suelta sale para adelante, por abajo."""
    roll((0, 0, 0), rot("Z", 90), 0.036)


BOX = 0.46


def medkit():
    """Apoyado: las trabas del lado de quien lo lleva y la bisagra del otro. Adentro, un rollo suelto que se saca y lo demas."""
    scan("medical_box", scale=BOX)
    floor = 0.0035
    roll((-0.062, -0.022, floor + 0.0165), rot("Z", 90), 0.0205)
    roll((-0.062, 0.030, floor + 0.0165), rot("Z", 84), 0.0205)
    flat("paper", (0.52, 0.48, 0.38), 0.85)
    flat("paper_band", (0.045, 0.16, 0.085), 0.8)
    flat("amber", (0.20, 0.075, 0.018), 0.22)
    flat("cap", (0.66, 0.65, 0.60), 0.5)
    # Sobres de gasa apilados, un frasco acostado y una tela doblada.
    for k, (x, y, turn) in enumerate(((0.012, 0.028, 4), (0.014, 0.024, -5), (0.010, 0.027, 2))):
        z = floor + 0.004 + k * 0.0078
        box((0.066, 0.052, 0.0070), (x, y, z), "paper", rot("Z", turn), 0.0014)
        box((0.067, 0.012, 0.0072), (x, y, z), "paper_band", rot("Z", turn), 0.0008)
    lay = rot("Y", 90)
    lathe([(0, 0), (0.0125, 0), (0.0135, 0.0015), (0.0135, 0.040), (0.0120, 0.0440), (0.0085, 0.0465), (0.0085, 0.049)], "amber", (-0.012, -0.040, floor + 0.0135), lay, sides=20)
    lathe([(0.0098, 0.0480), (0.0100, 0.0490), (0.0100, 0.0580), (0.0090, 0.0590), (0, 0.0592)], "cap", (-0.012, -0.040, floor + 0.0135), lay, sides=20)
    for k in range(3):
        box((0.040 - k * 0.002, 0.082 - k * 0.003, 0.0055), (0.078, 0.002, floor + 0.003 + k * 0.0060), "sack", rot("Z", (-3, 2, -1)[k]), 0.0022)


# --- Recursos, municion y polvos, para la mano: lo mismo que muestra su icono, apoyado en la palma. -----------------------

def palmful(build, wide, turn=None):
    """Lleva lo que arma `build` a `wide` metros en su lado mas largo, centrado y apoyado donde empieza la palma."""
    obj = kit.gather(build)
    if turn:
        kit.place(obj, turn=turn)
    lo, hi = kit.bounds(obj)
    k = wide / max(hi[i] - lo[i] for i in range(3))
    mid = (lo + hi) / 2
    return kit.place(obj, (-mid.x * k, -mid.y * k, -lo.z * k - 0.026), None, k)


def wood():
    """Troncos cortados, atados con cuerda."""
    flat("cut", (0.42, 0.25, 0.12), 0.85)
    flat("ring", (0.22, 0.115, 0.05), 0.9)
    def logs():
        spots = [(-0.021, 0.0), (0.021, 0.001), (0.0, 0.036), (-0.041, 0.036), (0.041, 0.037), (-0.020, 0.071), (0.022, 0.070)]
        for i, (y, z) in enumerate(spots):
            r = 0.0195 + 0.0022 * math.sin(i * 2.7)
            long = 0.105 + 0.010 * math.sin(i * 1.9)
            shift = 0.008 * math.sin(i * 3.3)
            path = [Vector((shift - long + 2 * long * t / 5, y + 0.0018 * math.sin(t * 1.4 + i), z + 0.0015 * math.cos(t + i))) for t in range(6)]
            tube(path, [lambda a, r=r, i=i, t=t: r * (1 + 0.07 * math.sin(3 * a + i) + 0.03 * math.sin(7 * a + t)) for t in range(6)], "bark", 14, 7, cap=False, u=0.5)
            for s, end in ((-1, path[0]), (1, path[-1])):
                lathe([(0, 0.0008), (r * 1.01, 0)], "cut", end, rot("Y", 90 * s), 14, 9)
                for ring in (0.38, 0.70):
                    lathe([(r * ring, 0.0010), (r * (ring + 0.07), 0.0010)], "ring", end, rot("Y", 90 * s), 14, 9)
        for x in (-0.045, 0.038):
            around = [(-0.050, -0.012), (0.0, -0.022), (0.050, -0.012), (0.063, 0.036), (0.040, 0.084), (0.0, 0.093), (-0.040, 0.084), (-0.062, 0.036), (-0.050, -0.012)]
            for k in (0, 0.0048):
                tube(smooth_path([(x + k + 0.002 * math.sin(j), y, z) for j, (y, z) in enumerate(around)], 5), 0.0027, "string", 6)
    palmful(logs, 0.160, rot("Z", -20))


def stone():
    palmful(lambda: lumps("flint", 9, 0.030, 0.052, 0.045, 3, 0.62), 0.135)


def metal_ore():
    """Piedra oxidada con vetas de metal."""
    def ore():
        lumps("rust", 5, 0.040, 0.046, 0.030, 5, 0.70)
        lumps("ingot", 7, 0.0085, 0.060, 0.050, 9, 0.8)
    palmful(ore, 0.125)


def sulfur():
    def ore():
        lumps("sulfur", 8, 0.030, 0.050, 0.040, 6, 0.75)
        lumps("coal", 7, 0.015, 0.056, 0.052, 1, 0.8)
    palmful(ore, 0.130)


def cloth():
    """Lienzos doblados."""
    def pile():
        for i in range(5):
            z = 0.0085 * i
            a = 2.5 * math.sin(i * 2.1)
            loft([((x, 0.002 * math.sin(i + x * 40), z + 0.0012 * math.sin(x * 45 + i)), 0.052 + 0.0015 * math.sin(i * 1.7), 0.0044) for x in (-0.066, -0.063, -0.03, 0.0, 0.03, 0.062, 0.066)], "sack", 18, 5.5, 5, 0.8, 0.02, 60)
            kit.place(kit.bpy.context.scene.objects[-1], turn=rot("Z", a))
    palmful(pile, 0.130, rot("Z", 18))


def metal():
    palmful(lambda: bars("ingot", 1), 0.125)


def bowl(mat, size, high):
    """Un trapo abierto en la palma, con el polvo adentro."""
    N = 30
    b = kit.Builder()
    rows = []
    for k in range(7):
        t = k / 6
        row = []
        for i in range(N + 1):
            a = 2 * math.pi * i / N
            r = size * t * (1 + 0.13 * t * math.cos(4 * a) + 0.05 * t * math.sin(9 * a))
            row.append(b.vert(Vector((r * math.cos(a), r * math.sin(a), high * t ** 2.2 + 0.006 * t * t * math.sin(6 * a + 1))), (t * 2, i / N * 3), (0, 0, 1)))
        rows.append(row)
    b.grid(rows, 0)
    under = [[b.vert(Vector(b.verts[i]) - Vector((0, 0, 0.002)), b.uvs[i], (0, 0, -1)) for i in row] for row in rows]
    b.grid(under, 0)
    b.face_outwards(0)
    kit.from_builder(b, [mat], 70)


def powder(mat):
    def spill():
        bowl("sack", 0.075, 0.020)
        heap(mat, 0.050, 0.030, 0.0012, 2)
        kit.place(kit.bpy.context.scene.objects[-1], (0, 0, 0.004))
        lumps(mat, 9, 0.0035, 0.040, 0.010, 4)
    palmful(spill, 0.145)


def sulfur_powder():
    powder("sulfur")


def gunpowder():
    powder("powder")


def charcoal():
    palmful(lambda: lumps("coal", 12, 0.030, 0.056, 0.050, 2, 0.75), 0.130)


def gear_wheel(at, turn, r, teeth, mat):
    lathe([(r * 0.30, 0), (r * 0.80, 0), (r * 0.80, 0.006), (r * 0.30, 0.006), (r * 0.30, 0)], mat, at, turn, 20, 8)
    for i in range(teeth):
        a = 2 * math.pi * i / teeth
        box((r * 0.26, r * 0.20, 0.006), Vector(at) + turn @ Vector((r * 0.90 * math.cos(a), r * 0.90 * math.sin(a), 0.003)), mat, turn @ rot("Z", math.degrees(a)), 0.0006, 8)


def scrap():
    """Chapa doblada, engranajes, un tirante y bulones."""
    def junk():
        prism([(-0.055, 0.0), (-0.012, 0.004), (0.015, 0.022), (0.052, 0.018), (0.052, 0.0205), (0.014, 0.0250), (-0.013, 0.007), (-0.055, 0.003)], 0.060, "rust", (-0.010, 0.0, 0.010), rot("Z", 28), 0.0, 7)
        gear_wheel((0.034, -0.026, 0.020), rot("X", 28) @ rot("Y", 12), 0.027, 12, "worn")
        gear_wheel((0.010, 0.040, 0.030), rot("X", -34) @ rot("Y", -16), 0.019, 10, "worn")
        cyl((-0.070, -0.030, 0.008), (0.045, 0.012, 0.046), 0.0050, "worn", sides=10)
        cyl((-0.050, 0.044, 0.010), (0.060, 0.020, 0.012), 0.0042, "rust", sides=10)
        for x, y, z, a in ((-0.036, -0.034, 0.012, 20), (0.052, 0.022, 0.022, 110), (-0.020, 0.030, 0.026, 65)):
            t = rot("Z", a) @ rot("Y", 82)
            cyl(Vector((x, y, z)), Vector((x, y, z)) + t @ Vector((0, 0, 0.026)), 0.0036, "worn", sides=10)
            bolt((x, y, z), t @ Vector((0, 0, -1)), 0.0075, "worn")
    palmful(junk, 0.140)


def arrows():
    """Un manojo corto: puntas para adelante, plumas atras."""
    def bundle():
        for i in range(6):
            a = i * 1.05
            r = 0.0 if i == 0 else 0.0075
            y, z = r * math.cos(a), r * math.sin(a)
            fan = 1.9
            tail, tip = Vector((-0.150, y * fan, z * fan)), Vector((0.135 + 0.010 * math.sin(i * 2), y * fan, z * fan))
            cyl(tail, tip, 0.0032, "wood", sides=8)
            way = (tip - tail).normalized()
            loft([(tip + way * d, w, h) for d, w, h in ((-0.004, 0.0030, 0.0030), (0.004, 0.0072, 0.0028), (0.018, 0.0040, 0.0020), (0.030, 0.0006, 0.0006))], "flint", 8, 1.6, 9, 0.8, 0.1, 20)
            for k in range(3):
                t = rot("X", 120 * k + 40 * i)
                prism([(0.0030, -0.020), (0.0125, -0.016), (0.0115, 0.018), (0.0030, 0.026)], 0.0009, "string", tail + Vector((0.026, 0, 0)), t @ rot("Y", 90) @ rot("X", 0), 0.0, 9)
        for x in (-0.030, 0.026):
            bind((x, 0, 0), X, 0.0175, 0.0175, 4, 0.0036, 0.0030, "string", 2)
    palmful(bundle, 0.27, rot("Z", 58) @ rot("Y", -8))


def round_shell(at, turn, r, high, nose):
    lathe([(0, 0), (r * 1.10, 0), (r * 1.12, high * 0.02), (r * 0.94, high * 0.05), (r, high * 0.09), (r * 0.98, high * 0.70)], "brass", at, turn, 16, 14)
    lathe([(r * 0.93, high * 0.69), (r * 0.93, high * 0.76), (r * 0.70, high * nose), (0, high)], "copper", at, turn, 16, 14)


def ammo_9mm():
    """Caja de carton abierta con las balas paradas."""
    flat("inside", (0.10, 0.075, 0.05), 0.9)
    def carton():
        w, d, h, t = 0.076, 0.052, 0.034, 0.0022
        for size, at in (((w, d, t), (0, 0, t / 2)), ((w, t, h), (0, d / 2, h / 2)), ((w, t, h), (0, -d / 2, h / 2)), ((t, d, h), (w / 2, 0, h / 2)), ((t, d, h), (-w / 2, 0, h / 2))):
            box(size, at, "olive", None, 0.0005, 9)
        box((w, 0.050, t), (0, d / 2 + 0.017, h + 0.019), "olive", rot("X", 50), 0.0005, 9)
        box((w * 0.94, d * 0.92, 0.002), (0, 0, h * 0.60), "inside")
        for i in range(6):
            for j in range(4):
                round_shell((-0.0305 + 0.0122 * i, -0.0180 + 0.0120 * j, h * 0.55), Matrix.Identity(3), 0.0047, 0.024, 0.92)
    palmful(carton, 0.100, rot("Z", 24))
    # Dos sueltas, delante de la caja.
    for x, y, a in ((-0.030, -0.052, 60), (0.012, -0.056, 100)):
        round_shell((x, y, -0.021), rot("Z", a) @ rot("Y", 90), 0.0050, 0.026, 0.92)


def shell():
    def three():
        for i, (y, z) in enumerate(((-0.0125, 0), (0.0125, 0), (0.0, 0.0215))):
            t = rot("Y", 90) @ rot("Z", i * 50)
            at = (-0.034 + 0.004 * i, y, z)
            lathe([(0, 0), (0.0128, 0), (0.0128, 0.003), (0.0114, 0.004), (0.0114, 0.021), (0.0110, 0.0215)], "brass", at, t, 22, 9)
            lathe([(0.0110, 0.0210), (0.0110, 0.064), (0.0098, 0.0675), (0.0072, 0.0680), (0.0060, 0.0650), (0, 0.0648)], "red", at, t, 22, 9)
    palmful(three, 0.105, rot("Z", -28))


def ammo_762():
    def five():
        for i, (y, z) in enumerate(((-0.0150, 0), (0.0, 0), (0.0150, 0), (-0.0075, 0.0128), (0.0075, 0.0128))):
            t = rot("Y", 90)
            at = (-0.036 + 0.003 * math.sin(i * 2), y, z)
            lathe([(0, 0), (0.0066, 0), (0.0068, 0.0012), (0.0055, 0.002), (0.0062, 0.0035), (0.0058, 0.036), (0.0043, 0.0425), (0.0043, 0.05)], "brass", at, t, 16, 12)
            lathe([(0.0039, 0.049), (0.0039, 0.058), (0.003, 0.066), (0.0014, 0.0735), (0, 0.075)], "copper", at, t, 16, 12)
        for x in (-0.012,):
            bind((x, 0, 0.0055), X, 0.0235, 0.0155, 3, 0.0034, 0.0028, "string", 4)
    palmful(five, 0.115, rot("Z", -26))


def leather():
    """Cuero enrollado, con dos tientos."""
    def rolled():
        N, L = 46, 0.070
        b = kit.Builder()
        spiral = []
        for i in range(N + 1):
            t = i / N
            a = 2 * math.pi * 2.6 * t
            r = 0.008 + 0.019 * t
            spiral.append(Vector((0, r * math.cos(a), r * math.sin(a) * 0.86)))
        # La punta del cuero cuelga apenas.
        spiral += [spiral[-1] + Vector((0, 0.006, -0.010)), spiral[-1] + Vector((0, 0.009, -0.019))]
        for s in (1, -1):
            rows = []
            for j in range(9):
                x = -L + 2 * L * j / 8
                rows.append([b.vert(p + Vector((x + 0.003 * math.sin(k * 0.5) * (abs(j - 4) == 4), 0, 0)) + p.normalized() * (0.0011 * s), (x * 7, k * 0.12), p.normalized() * s) for k, p in enumerate(spiral)])
            b.grid(rows, 0)
        kit.from_builder(b, ["hide"], 70)
        obj = kit.bpy.context.scene.objects[-1]
        obj.data.materials[0].use_backface_culling = False
        # Los cantos del rollo: si no, se ve a traves.
        for side in (-1, 1):
            lathe([(0, 0), (0.0255, 0)], "hide", (side * (L - 0.004), 0, 0), rot("Y", 90 * side), 20, 9)
        for x in (-0.034, 0.034):
            tube([(x, 0.0305 * math.cos(k / 18 * 2 * math.pi), 0.0268 * math.sin(k / 18 * 2 * math.pi)) for k in range(19)], 0.0024, "burnt", 6, cap=False)
    palmful(rolled, 0.150, rot("Z", -22))


def animal_fat():
    palmful(lambda: lumps("tallow", 5, 0.036, 0.040, 0.022, 7, 0.40), 0.120)


kit.setup(SRC, OUT, NAME)
reset()
globals()[NAME]()
obj = join_all()
levels(obj, [int(n) for n in LIMITS.split(",")])
print("TRIS", NAME, triangles(obj), [[round(c, 3) for c in p] for p in kit.bounds(obj)])
export(os.path.join(OUT, f"{NAME}.glb"), colors=False)
