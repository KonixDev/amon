"""Torre de vigía: torre de madera de patas cruzadas con escalera en tramos, cabina con balcón y reflector; abajo, el campamento
de los que miraban. El balcón está roto de los dos lados: a la caja militar se llega por un tablón o de un salto.

    blender -b --factory-startup -P watchtower.py -- <carpeta de salida> <carpeta blood/sites>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector, noise
from common_site import BOTH, FAR, NEAR, UV, Site, lerp
from parts_monte import (CANVAS, DARK, IRON, PAINT, PLANK, bunk, cable, campfire, chair, chest, cloth, cut_floor, deck, firewood, log,
                         plank_wall, rail, roof_solid, sandbag, stairs, stump, table, tin, tin_roof)
from parts_rock import coil, lathe, stone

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


# --- Helpers locales de detalle para la torre de vigía ----------------------------------------------------------------------
STROKES = {
    "V": [(0.0, 1.0, 0.5, 0.0), (0.5, 0.0, 1.0, 1.0)],
    "I": [(0.5, 0.0, 0.5, 1.0), (0.2, 1.0, 0.8, 1.0), (0.2, 0.0, 0.8, 0.0)],
    "G": [(0.9, 0.82, 0.72, 1.0), (0.72, 1.0, 0.22, 1.0), (0.22, 1.0, 0.05, 0.78), (0.05, 0.78, 0.05, 0.22),
          (0.05, 0.22, 0.22, 0.0), (0.22, 0.0, 0.82, 0.0), (0.82, 0.0, 0.95, 0.22), (0.95, 0.22, 0.95, 0.48), (0.52, 0.48, 0.95, 0.48)],
    "A": [(0.0, 0.0, 0.5, 1.0), (0.5, 1.0, 1.0, 0.0), (0.22, 0.36, 0.78, 0.36)],
}


def jerrycan(s, x, y, z, yaw=0.0, tint=(0.64, 0.20, 0.16), lying=False):
    """Bidón metálico tipo jerrycan de 20 L con nervios, manija y tapa."""
    s.push(x, y, z, yaw)
    if lying:
        s.push(0, 0.09, 0, 0, 0, math.pi / 2)
        s.push(0, -0.23, 0)
    s.box((0, 0.21, 0), (0.17, 0.42, 0.33), PAINT, tint, NEAR, step=2)
    # Manija triple arriba y pico con tapa.
    for dz in (-0.11, 0.0, 0.11):
        s.box((0, 0.445, dz), (0.032, 0.055, 0.026), PAINT, [c * 0.88 for c in tint], NEAR)
    s.box((0, 0.47, 0.0), (0.032, 0.024, 0.25), PAINT, [c * 0.92 for c in tint], NEAR)
    s.tube((0.0, 0.415, -0.11), (0.0, 0.465, -0.145), 0.024, sides=7, mat=IRON, tint=(0.45, 0.42, 0.40), lods=NEAR)
    # Relieve en X en los costados.
    for sx in (-1, 1):
        s.beam((sx * 0.088, 0.08, -0.11), (sx * 0.088, 0.34, 0.11), 0.012, 0.022, PAINT, [c * 0.78 for c in tint], NEAR)
        s.beam((sx * 0.088, 0.08, 0.11), (sx * 0.088, 0.34, -0.11), 0.012, 0.022, PAINT, [c * 0.78 for c in tint], NEAR)
    if lying:
        s.pop()
        s.pop()
    s.pop()


def ammo_box(s, x, y, z, yaw=0.0, tint=(0.34, 0.40, 0.26), open_lid=False):
    """Caja metálica militar de munición con broche y manija."""
    s.push(x, y, z, yaw)
    s.box((0, 0.10, 0), (0.16, 0.20, 0.32), PAINT, tint, NEAR, step=2)
    if open_lid:
        s.push(0, 0.20, 0.16, 0, -1.35)
        s.box((0, 0.018, -0.16), (0.175, 0.036, 0.34), PAINT, [c * 0.9 for c in tint], NEAR)
        s.pop()
    else:
        s.box((0, 0.205, 0), (0.175, 0.034, 0.335), PAINT, [c * 0.92 for c in tint], NEAR)
        s.beam((0, 0.232, -0.06), (0, 0.232, 0.06), 0.016, 0.014, IRON, (0.45, 0.44, 0.42), NEAR)
    s.box((0, 0.145, -0.168), (0.045, 0.075, 0.018), IRON, (0.52, 0.48, 0.42), NEAR)
    s.pop()


def bucket(s, x, y, z, yaw=0.0, tint=(0.66, 0.68, 0.70), rag_tint=None):
    """Balde de chapa con asa de alambre y opcionalmente un trapo colgando."""
    s.push(x, y, z, yaw)
    s.tube((0, 0, 0), (0, 0.28, 0), 0.115, 0.15, sides=11, mat=PAINT, tint=tint, caps=False, lods=NEAR)
    lathe(s, [(0.142, 0.28), (0.108, 0.015), (0.01, 0.015)], IRON, 11, (0.32, 0.30, 0.28), NEAR, inside=True, smooth=False)
    s.tube((0, 0.272, 0), (0, 0.286, 0), 0.154, sides=11, mat=IRON, tint=(0.55, 0.52, 0.50), caps=False, lods=NEAR)
    # Asa apoyada hacia un costado.
    prev = Vector((-0.15, 0.27, 0))
    for i in range(1, 7):
        a = math.pi * i / 6
        q = Vector((-math.cos(a) * 0.155, 0.27 + math.sin(a) * 0.05, math.sin(a) * 0.14))
        s.tube(prev, q, 0.006, sides=4, mat=IRON, caps=False, lods=NEAR)
        prev = q
    if rag_tint:
        cloth(s, lambda u, v: (0.145 + 0.05 * v, 0.28 - 0.18 * v + 0.02 * math.sin(u * 5), (u - 0.5) * 0.14), 4, 4, tint=rag_tint, lods=NEAR)
    s.pop()


def coffee_pot(s, x, y, z, yaw=0.0, tint=(0.24, 0.34, 0.44)):
    """Cafetera enlozada con pico, tapa y manija."""
    s.push(x, y, z, yaw)
    s.tube((0, 0, 0), (0, 0.17, 0), 0.072, 0.052, sides=10, mat=PAINT, tint=tint, lods=NEAR)
    s.tube((0, 0.17, 0), (0, 0.195, 0), 0.054, 0.018, sides=10, mat=PAINT, tint=[c * 0.9 for c in tint], lods=NEAR)
    s.tube((0, 0.195, 0), (0, 0.215, 0), 0.014, sides=6, mat=DARK, tint=(0.2, 0.18, 0.16), lods=NEAR)
    s.tube((0.045, 0.09, 0), (0.105, 0.165, 0), 0.014, 0.009, sides=6, mat=PAINT, tint=tint, lods=NEAR)
    for a, b in (((-0.055, 0.145, 0), (-0.105, 0.135, 0)), ((-0.105, 0.135, 0), (-0.105, 0.045, 0)), ((-0.105, 0.045, 0), (-0.065, 0.035, 0))):
        s.tube(a, b, 0.008, sides=5, mat=IRON, tint=(0.35, 0.34, 0.34), lods=NEAR)
    s.pop()


def bottle(s, x, y, z, h=0.26, r=0.038, tint=(0.26, 0.44, 0.22), lying=None):
    """Botella de vidrio o lata alta."""
    s.push(x, y + (0.0 if lying is None else r), z, lying or 0.0)
    if lying is not None:
        s.push(0, 0, 0, 0, math.pi / 2)
    s.tube((0, 0, 0), (0, h * 0.62, 0), r, sides=8, mat="glass_dirty", tint=tint, lods=NEAR)
    s.tube((0, h * 0.62, 0), (0, h * 0.78, 0), r, r * 0.42, sides=8, mat="glass_dirty", tint=tint, caps=False, lods=NEAR)
    s.tube((0, h * 0.78, 0), (0, h, 0), r * 0.42, sides=8, mat="glass_dirty", tint=tint, lods=NEAR)
    if lying is not None:
        s.pop()
    s.pop()


def tin_can(s, x, y, z, h=0.11, r=0.042, tint=(0.76, 0.72, 0.64), lying=None):
    """Lata de conserva parada o tirada."""
    s.push(x, y + (0.0 if lying is None else r), z, lying or 0.0)
    if lying is not None:
        s.push(0, 0, 0, 0, math.pi / 2)
    s.tube((0, 0, 0), (0, h, 0), r, sides=8, mat=PAINT, tint=tint, lods=NEAR)
    if lying is not None:
        s.pop()
    s.pop()


def backpack(s, x, y, z, yaw=0.0, tint=(0.40, 0.44, 0.30)):
    """Mochila de lona con tapa, bolsillos, correas y manta arrollada arriba."""
    s.push(x, y, z, yaw)
    s.box((0, 0.24, 0), (0.34, 0.46, 0.22), CANVAS, tint, NEAR, step=2)
    s.box((0, 0.46, -0.02), (0.35, 0.09, 0.24), CANVAS, [c * 0.90 for c in tint], NEAR)
    for sx in (-1, 1):
        s.box((sx * 0.195, 0.18, 0.0), (0.07, 0.24, 0.15), CANVAS, [c * 0.94 for c in tint], NEAR)
        s.box((sx * 0.10, 0.35, -0.12), (0.028, 0.26, 0.015), DARK, (0.32, 0.26, 0.20), NEAR)
        s.box((sx * 0.10, 0.26, 0.125), (0.04, 0.36, 0.022), CANVAS, (0.34, 0.30, 0.22), NEAR)
    # Manta arrollada atada arriba.
    s.tube((-0.20, 0.54, 0.02), (0.20, 0.54, 0.02), 0.072, sides=9, mat=CANVAS, tint=(0.56, 0.36, 0.28), lods=NEAR)
    s.pop()


def boots_pair(s, x, y, z, yaw=0.0):
    """Par de borcegos gastados apoyados en el piso."""
    s.push(x, y, z, yaw)
    leather = (0.42, 0.28, 0.18)
    sole = (0.18, 0.17, 0.16)
    for sx, dyaw, dz in ((-0.09, 0.12, 0.0), (0.09, -0.18, 0.04)):
        s.push(sx, 0, dz, dyaw)
        s.box((0, 0.018, 0.0), (0.105, 0.036, 0.28), DARK, sole, NEAR)
        s.box((0, 0.075, -0.02), (0.10, 0.095, 0.25), DARK, leather, NEAR)
        s.box((0, 0.18, 0.055), (0.095, 0.16, 0.115), DARK, [c * 0.90 for c in leather], NEAR)
        s.pop()
    s.pop()


def sleeping_bag(s, x, y, z, yaw=0.0, tint=(0.36, 0.44, 0.34), rolled=False):
    """Bolsa de dormir extendida o enrollada."""
    s.push(x, y, z, yaw)
    if rolled:
        s.tube((-0.30, 0.13, 0), (0.30, 0.13, 0), 0.13, sides=10, mat=CANVAS, tint=tint, lods=NEAR)
        for q in (-0.18, 0.18):
            s.tube((q - 0.015, 0.13, 0), (q + 0.015, 0.13, 0), 0.136, sides=10, mat=DARK, tint=(0.24, 0.22, 0.18), caps=False, lods=NEAR)
    else:
        s.box((0, 0.055, 0.05), (0.72, 0.11, 1.72), CANVAS, tint, NEAR, step=1.5)
        s.box((0, 0.105, -0.58), (0.68, 0.04, 0.38), CANVAS, (0.78, 0.74, 0.64), NEAR)
        stone(s, (0, 0.12, -0.78), (0.46, 0.12, 0.26), CANVAS, (0.82, 0.78, 0.68), NEAR, 0.06, 1)
    s.pop()


def stool(s, x, y, z, yaw=0.0, h=0.46):
    """Taburete rústico de tres o cuatro patas."""
    s.push(x, y, z, yaw)
    s.tube((0, h - 0.04, 0), (0, h, 0), 0.18, sides=10, mat=PLANK, tint=s.tint(0.10, 0.92), lods=NEAR)
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        s.beam((math.cos(a) * 0.11, h - 0.03, math.sin(a) * 0.11), (math.cos(a) * 0.17, 0, math.sin(a) * 0.17), 0.038, 0.038, DARK, lods=NEAR)
    for i in range(4):
        a0, a1 = math.pi / 4 + i * math.pi / 2, math.pi / 4 + (i + 1) * math.pi / 2
        s.beam((math.cos(a0) * 0.15, h * 0.32, math.sin(a0) * 0.15), (math.cos(a1) * 0.15, h * 0.32, math.sin(a1) * 0.15), 0.025, 0.025, DARK, lods=NEAR)
    s.pop()


def field_radio(s, x, y, z, yaw=0.0, lit=False):
    """Radio de campaña con cuadrante, rejilla, perillas, micrófono y antena."""
    s.push(x, y, z, yaw)
    olive = (0.38, 0.44, 0.32)
    s.box((0, 0.14, 0), (0.44, 0.28, 0.28), PAINT, olive, NEAR, step=2)
    s.box((0, 0.14, -0.145), (0.40, 0.24, 0.012), IRON, (0.28, 0.30, 0.26), NEAR)
    s.tube((-0.11, 0.175, -0.148), (-0.11, 0.175, -0.16), 0.052, sides=10, mat="lamp_glow" if lit else "glass_dirty", tint=(1.0, 0.8, 0.45) if lit else (0.9, 0.95, 0.9), lods=NEAR)
    for k in range(4):
        s.box((0.09, 0.11 + k * 0.032, -0.152), (0.14, 0.012, 0.008), DARK, (0.14, 0.14, 0.14), NEAR)
    for k in range(4):
        s.tube((-0.15 + k * 0.095, 0.06, -0.148), (-0.15 + k * 0.095, 0.06, -0.175), 0.018, sides=7, mat=DARK, tint=(0.18, 0.18, 0.18), lods=NEAR)
    # Antena telescópica y micrófono de mano apoyado al costado.
    s.tube((0.17, 0.28, 0.08), (0.20, 0.95, 0.12), 0.008, 0.004, sides=5, mat=IRON, tint=(0.75, 0.75, 0.78), lods=NEAR)
    s.box((0.29, 0.025, -0.02), (0.075, 0.045, 0.11), DARK, (0.20, 0.20, 0.22), NEAR)
    cable(s, (0.17, 0.06, -0.15), (0.27, 0.03, -0.06), 0.03, 0.007, 4, DARK, (0.15, 0.15, 0.15))
    s.pop()


def storm_lantern(s, x, y, z, lit=True):
    """Farol a kerosene de mesa (solo visual, sin sumar luz dinámica)."""
    s.push(x, y, z)
    s.tube((0, 0, 0), (0, 0.07, 0), 0.082, 0.068, sides=10, mat=PAINT, tint=(0.64, 0.22, 0.16), lods=NEAR)
    s.tube((0, 0.07, 0), (0, 0.19, 0), 0.044, 0.038, sides=10, mat="lamp_glow" if lit else "glass_dirty", tint=(1.0, 0.85, 0.55) if lit else (0.9, 0.9, 0.9), lods=NEAR)
    s.tube((0, 0.19, 0), (0, 0.24, 0), 0.065, 0.025, sides=10, mat=PAINT, tint=(0.64, 0.22, 0.16), lods=NEAR)
    for sx in (-1, 1):
        s.tube((sx * 0.068, 0.06, 0), (sx * 0.068, 0.21, 0), 0.006, sides=4, mat=IRON, lods=NEAR)
    s.pop()


def portable_generator(s, x, y, z, yaw=0.0):
    """Generador portátil de obra en jaula tubular de hierro con motor, tanque, escape y ruedas."""
    s.push(x, y, z, yaw)
    yel = (0.76, 0.56, 0.18)
    blk = (0.20, 0.20, 0.22)
    # Jaula tubular (1.02 x 0.68 x 0.58).
    w, h, d = 0.50, 0.66, 0.28
    for sx in (-1, 1):
        for sz in (-1, 1):
            s.tube((sx * w, 0.08, sz * d), (sx * w, h, sz * d), 0.020, sides=6, mat=IRON, tint=(0.35, 0.34, 0.32), lods=BOTH)
    for yy in (0.08, h):
        for sz in (-1, 1):
            s.tube((-w, yy, sz * d), (w, yy, sz * d), 0.020, sides=6, mat=IRON, tint=(0.35, 0.34, 0.32), lods=BOTH if yy > 0.3 else NEAR)
        for sx in (-1, 1):
            s.tube((sx * w, yy, -d), (sx * w, yy, d), 0.020, sides=6, mat=IRON, tint=(0.35, 0.34, 0.32), lods=NEAR)
    # Bloque del motor, alternador y tanque superior.
    s.box((-0.14, 0.30, 0), (0.44, 0.34, 0.38), IRON, (0.42, 0.40, 0.38), BOTH, step=2)
    s.tube((0.08, 0.29, 0), (0.42, 0.29, 0), 0.16, sides=12, mat=PAINT, tint=yel, lods=BOTH)
    s.box((0.0, 0.56, 0), (0.76, 0.17, 0.44), PAINT, yel, BOTH, step=2)
    s.tube((0.20, 0.645, 0.08), (0.20, 0.685, 0.08), 0.035, sides=8, mat=IRON, tint=blk, lods=NEAR)
    # Escape y silenciador trasero.
    s.box((-0.38, 0.44, 0.14), (0.22, 0.16, 0.14), IRON, (0.52, 0.38, 0.30), NEAR)
    s.tube((-0.44, 0.46, 0.18), (-0.56, 0.50, 0.24), 0.024, sides=7, mat=IRON, tint=(0.45, 0.35, 0.28), lods=NEAR)
    # Tablero de control frontal con relojes y tomas.
    s.box((0.46, 0.42, -0.02), (0.04, 0.28, 0.38), IRON, (0.25, 0.25, 0.27), NEAR)
    for dz in (-0.09, 0.05):
        s.tube((0.48, 0.47, dz), (0.495, 0.47, dz), 0.032, sides=8, mat="glass_dirty", tint=(0.95, 0.95, 0.9), lods=NEAR)
    for dz in (-0.10, -0.02, 0.06):
        s.box((0.485, 0.35, dz), (0.02, 0.045, 0.045), PAINT, (0.75, 0.22, 0.18), NEAR)
    # Dos ruedas de goma de un lado y patas del otro.
    for sz in (-1, 1):
        s.tube((-0.38, 0.13, sz * 0.32), (-0.38, 0.13, sz * 0.39), 0.13, sides=12, mat=DARK, tint=blk, lods=NEAR)
        s.tube((-0.38, 0.13, sz * 0.385), (-0.38, 0.13, sz * 0.40), 0.055, sides=8, mat=PAINT, tint=yel, lods=NEAR)
        s.box((0.36, 0.04, sz * 0.24), (0.07, 0.08, 0.07), DARK, blk, NEAR)
    s.solid((0, 0.38, 0), (1.06, 0.76, 0.68))
    s.pop()


def tool_shovel(s, x, y, z, yaw=0.0, lean=0.18):
    """Pala apoyada."""
    s.push(x, y, z, yaw, lean)
    s.tube((0, 0.24, 0), (0, 1.24, 0), 0.019, sides=6, mat=PLANK, tint=(0.86, 0.76, 0.58), lods=NEAR)
    s.box((0, 1.28, 0), (0.12, 0.024, 0.024), DARK, (0.4, 0.36, 0.32), NEAR)
    for sx in (-0.055, 0.055):
        s.box((sx, 1.23, 0), (0.018, 0.085, 0.022), IRON, lods=NEAR)
    s.box((0, 0.12, 0), (0.21, 0.24, 0.016), IRON, (0.58, 0.54, 0.50), NEAR)
    s.pop()


def tool_pickaxe(s, x, y, z, yaw=0.0, lean=0.22):
    """Pico apoyado."""
    s.push(x, y, z, yaw, lean)
    s.tube((0, 0.0, 0), (0, 0.92, 0), 0.022, 0.026, sides=6, mat=PLANK, tint=(0.84, 0.72, 0.54), lods=NEAR)
    s.beam((-0.28, 0.85, 0), (0.0, 0.90, 0), 0.042, 0.048, IRON, (0.46, 0.44, 0.42), NEAR)
    s.beam((0.0, 0.90, 0), (0.26, 0.84, 0), 0.055, 0.028, IRON, (0.46, 0.44, 0.42), NEAR)
    s.pop()


def tool_hammer(s, x, y, z, yaw=0.0, tilt=0.0):
    """Maza / martillo."""
    s.push(x, y, z, yaw, tilt)
    s.tube((0, 0.0, 0), (0, 0.52, 0), 0.017, sides=6, mat=PLANK, tint=(0.88, 0.76, 0.56), lods=NEAR)
    s.box((0, 0.50, 0), (0.17, 0.068, 0.062), IRON, (0.42, 0.40, 0.38), NEAR)
    s.pop()


def book_row(s, x, y, z, yaw=0.0, count=7):
    """Hilera de libros de distintos tamaños, algunos inclinados."""
    s.push(x, y, z, yaw)
    palette = [(0.56, 0.22, 0.18), (0.22, 0.32, 0.46), (0.68, 0.58, 0.32), (0.26, 0.40, 0.28), (0.48, 0.34, 0.24), (0.76, 0.72, 0.60)]
    cx = 0.0
    for i in range(count):
        th = s.rng.uniform(0.024, 0.042)
        hi = s.rng.uniform(0.18, 0.26)
        dp = s.rng.uniform(0.14, 0.19)
        lean = 0.22 if i == count - 1 else s.rng.uniform(-0.04, 0.04)
        s.push(cx + th / 2 + (0.04 if i == count - 1 else 0.0), hi / 2, 0, 0, 0, lean)
        s.box((0, 0, 0), (th, hi, dp), "plaster_damp", palette[i % len(palette)], NEAR)
        s.pop()
        cx += th + 0.005
    s.pop()


def rustic_sign(s, x, z, yaw=0.0, text="VIGIA"):
    """Cartel rústico de madera con flecha y letras en relieve mirando a -Z local."""
    s.push(x, 0, z, yaw)
    # Poste con riostra lateral y piedra en la base.
    s.beam((0.0, -0.15, 0.0), (0.04, 1.82, -0.03), 0.11, 0.11, DARK, s.tint(0.08, 0.92), BOTH)
    s.beam((0.02, 0.45, 0.0), (0.46, 0.0, 0.05), 0.07, 0.07, DARK, lods=NEAR)
    stone(s, (-0.12, 0.08, 0.05), (0.28, 0.18, 0.24), "rock_quarry", cuts=1, lods=NEAR)
    # Tablero de dos tablas con punta de flecha apuntando hacia el acceso de la torre.
    s.push(0.02, 1.44, -0.07, 0, 0, -0.04)
    for dy in (-0.12, 0.12):
        s.box((0.0, dy, 0.0), (1.18, 0.22, 0.035), DARK, (0.58, 0.50, 0.40), BOTH, step=2)
    # Punta de flecha derecha (apunta hacia la torre desde x=+2.05).
    s.beam((-0.58, 0.20, 0.0), (-0.82, 0.0, 0.0), 0.035, 0.10, DARK, (0.55, 0.48, 0.38), BOTH)
    s.beam((-0.58, -0.20, 0.0), (-0.82, 0.0, 0.0), 0.035, 0.10, DARK, (0.55, 0.48, 0.38), BOTH)
    # Flejes oxidados y clavos.
    for sx in (-0.42, 0.42):
        s.box((sx, 0.0, 0.024), (0.04, 0.44, 0.015), IRON, (0.5, 0.46, 0.42), NEAR)
    # Letras en relieve (cajas finas: sin caras al revés).
    high, wide, pitch = 0.24, 0.14, 0.19
    x0 = -pitch * (len(text) - 1) / 2 - wide / 2
    for i, ch in enumerate(text):
        for ax, ay, bx, by in STROKES.get(ch, ()):
            # Mirando de frente a -Z, la derecha del lector es -X.
            p0 = Vector((-(x0 + i * pitch + ax * wide), (ay - 0.5) * high, -0.026))
            p1 = Vector((-(x0 + i * pitch + bx * wide), (by - 0.5) * high, -0.026))
            s.beam(p0, p1, 0.030, 0.016, "plaster_damp", (0.98, 0.93, 0.76), NEAR)
    s.pop()
    s.pop()


def grass_tuft(s, x, z, scale=1.0, dry=0.5):
    """Mata de pasto seco / maleza de hojas finas dobles (sin caras al revés)."""
    n = 7
    base_tint = (lerp(0.32, 0.58, dry), lerp(0.38, 0.50, dry), lerp(0.18, 0.25, dry))
    for i in range(n):
        a = 2 * math.pi * i / n + s.rng.uniform(-0.32, 0.32)
        h = scale * s.rng.uniform(0.28, 0.56)
        w = scale * s.rng.uniform(0.032, 0.052)
        lean = scale * s.rng.uniform(0.14, 0.34)
        ca, sa = math.cos(a), math.sin(a)
        px, pz = -sa * w, ca * w
        p0 = Vector((x + ca * 0.04 - px, -0.02, z + sa * 0.04 - pz))
        p1 = Vector((x + ca * 0.04 + px, -0.02, z + sa * 0.04 + pz))
        p2 = Vector((x + ca * (0.04 + lean * 0.55) + px * 0.55, h * 0.58, z + sa * (0.04 + lean * 0.55) + pz * 0.55))
        p3 = Vector((x + ca * (0.04 + lean * 0.55) - px * 0.55, h * 0.58, z + sa * (0.04 + lean * 0.55) - pz * 0.55))
        tip = Vector((x + ca * (0.04 + lean), h, z + sa * (0.04 + lean)))
        nrm = (p1 - p0).cross(p2 - p0).normalized()
        t = tuple(c * s.rng.uniform(0.84, 1.14) for c in base_tint)
        uv4 = [(0.0, 0.0), (0.12, 0.0), (0.10, 0.25), (0.02, 0.25)]
        uv3 = [(0.02, 0.25), (0.10, 0.25), (0.06, 0.45)]
        s.poly([p0, p1, p2, p3], nrm, uv4, CANVAS, t, NEAR)
        s.poly([p0 - nrm * 0.002, p1 - nrm * 0.002, p2 - nrm * 0.002, p3 - nrm * 0.002], -nrm, uv4, CANVAS, [c * 0.85 for c in t], NEAR)
        s.poly([p3, p2, tip], nrm, uv3, CANVAS, t, NEAR)
        s.poly([p3 - nrm * 0.002, p2 - nrm * 0.002, tip - nrm * 0.002], -nrm, uv3, CANVAS, [c * 0.85 for c in t], NEAR)


def window_dressing(s, a, b, y0, y1, out_dir, shutter_left=False, shutter_right=False, curtain=False, board=False):
    """Alféizar, goterón, postigos, cortina de lona o tabla clavada sobre una ventana (solo visual NEAR)."""
    a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
    d = b - a
    L = d.length
    du = d / L
    out = Vector((out_dir[0], 0, out_dir[1])).normalized()
    mid = (a + b) / 2
    yaw = math.atan2(-du.z, du.x)
    # Alféizar saliente y goterón superior.
    s.push(mid.x, y0 - 0.025, mid.z, yaw)
    s.box((0, 0, 0), (L + 0.22, 0.055, 0.19), DARK, s.tint(0.08, 0.86), NEAR, step=2)
    s.box((0, y1 - y0 + 0.065, 0), (L + 0.26, 0.065, 0.17), DARK, s.tint(0.08, 0.82), NEAR, step=2)
    s.pop()
    h = y1 - y0
    # Postigos exteriores rústicos (algunos medio sueltos/torcidos, siempre del lado exterior).
    out_sign = 1.0 if out.dot(Vector((du.z, 0, -du.x))) > 0 else -1.0
    if shutter_left:
        p = a + out * 0.085
        s.push(p.x, y0, p.z, yaw + out_sign * 0.22, roll=0.04)
        s.box((-0.24, h / 2, 0), (0.44, h - 0.04, 0.03), PLANK, s.tint(0.10, 0.78), NEAR, step=2)
        for yy in (0.18, h - 0.18):
            s.box((-0.24, yy, out_sign * 0.02), (0.40, 0.055, 0.014), IRON, (0.45, 0.42, 0.40), NEAR)
        s.pop()
    if shutter_right:
        p = b + out * 0.085
        s.push(p.x, y0, p.z, yaw - out_sign * 0.22, roll=-0.06)
        s.box((0.24, h / 2, 0), (0.44, h - 0.04, 0.03), PLANK, s.tint(0.10, 0.76), NEAR, step=2)
        for yy in (0.18, h - 0.18):
            s.box((0.24, yy, out_sign * 0.02), (0.40, 0.055, 0.014), IRON, (0.45, 0.42, 0.40), NEAR)
        s.pop()
    # Tabla clavada en diagonal sobre vidrios rotos.
    if board:
        p0 = a + du * (L * 0.08) + out * 0.07 + Vector((0, y0 + h * 0.22, 0))
        p1 = a + du * (L * 0.92) + out * 0.07 + Vector((0, y0 + h * 0.64, 0))
        s.beam(p0, p1, 0.028, 0.15, PLANK, (0.92, 0.84, 0.68), NEAR)
    # Cortina / lona interior arrugada y caída.
    if curtain:
        inside = -out * 0.07
        s.tube(a + inside + Vector((0, y1 - 0.02, 0)), b + inside + Vector((0, y1 - 0.02, 0)), 0.010, sides=5, mat=IRON, lods=NEAR)
        cloth(
            s,
            lambda u, v: (
                a + du * (L * (0.04 + 0.34 * u))
                + inside * (1.0 + 0.35 * math.sin(u * 14.0) * (0.3 + 0.7 * v))
                + Vector((0, lerp(y1 - 0.03, y0 + 0.05, v) - 0.04 * math.sin(u * 7.0), 0))
            ),
            6, 5, tint=(0.64, 0.60, 0.48), lods=NEAR,
        )


# --- Torre: patas, anillos y cruces -----------------------------------------------------------------------------------------
s.chunk("c00")
for sx in (-1, 1):
    for sz in (-1, 1):
        cuts = (-0.3, LEVEL, LEVEL * 2, LEVEL * 3, FLOOR - 0.22)
        for y0, y1 in zip(cuts, cuts[1:]):
            s.beam((sx * half(y0), y0, sz * half(y0)), (sx * half(y1), y1, sz * half(y1)), 0.27, 0.27, DARK, s.tint(0.08, 1.0))
            m = (max(y0, 0) + y1) / 2
            s.solid((sx * half(m), m, sz * half(m)), (0.34, y1 - max(y0, 0), 0.34))
        s.box((sx * FOOT, 0.14, sz * FOOT), (0.66, 0.46, 0.66), "concrete_mossy", lods=BOTH, step=2)
        s.solid((sx * FOOT, 0.18, sz * FOOT), (0.66, 0.36, 0.66))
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
                # Hasta donde llega la cabeza: más arriba la cruz pasa por encima.
                y = lo + 0.24 + i * 0.44
                t = (y - lo) / (hi - lo)
                s.solid((lerp(-e * a, e * b, t), y, lerp(-a, -b, t) + q), (0.62, 0.46, 0.12))
        s.tube((0, (lo + hi) / 2 + 0.03, -(a + b) / 2 - 0.24), (0, (lo + hi) / 2 + 0.03, -(a + b) / 2 + 0.24), 0.045, sides=8, mat=IRON, lods=NEAR)
    s.pop()

with s.aside(155801):
    # Zapatas escalonadas con placas metálicas, escuadras y pernos de anclaje en las 4 patas.
    for sx in (-1, 1):
        for sz in (-1, 1):
            fx, fz = sx * FOOT, sz * FOOT
            s.box((fx, 0.07, fz), (0.86, 0.16, 0.86), "concrete_mossy", s.tint(0.08, 0.86), NEAR, step=2)
            s.box((fx, 0.385, fz), (0.72, 0.05, 0.72), "concrete_worn", s.tint(0.06, 0.92), NEAR, step=2)
            s.box((fx, 0.422, fz), (0.48, 0.028, 0.48), IRON, (0.46, 0.42, 0.38), NEAR)
            for ox in (-0.18, 0.18):
                for oz in (-0.18, 0.18):
                    s.tube((fx + ox, 0.43, fz + oz), (fx + ox, 0.485, fz + oz), 0.022, sides=6, mat=IRON, tint=(0.56, 0.50, 0.44), lods=NEAR)
            # Planchuelas laterales abrazando el pie de la pata con 2 bulones pasantes.
            for side in (-1, 1):
                s.box((fx + side * 0.15, 0.58, fz), (0.026, 0.32, 0.16), IRON, (0.48, 0.44, 0.40), NEAR)
                s.box((fx, 0.58, fz + side * 0.15), (0.16, 0.32, 0.026), IRON, (0.48, 0.44, 0.40), NEAR)
            for by in (0.51, 0.66):
                s.tube((fx - 0.185, by, fz), (fx + 0.185, by, fz), 0.018, sides=6, mat=IRON, tint=(0.62, 0.56, 0.50), lods=NEAR)
                s.tube((fx, by, fz - 0.185), (fx, by, fz + 0.185), 0.018, sides=6, mat=IRON, tint=(0.62, 0.56, 0.50), lods=NEAR)
    # Flejes metálicos con remaches en cada nivel de anillo y patas, más tuercas en los cruces.
    for k in range(1, 5):
        y = LEVEL * k - (0.30 if k < 4 else 0.24)
        h = half(y)
        for sx in (-1, 1):
            for sz in (-1, 1):
                px, pz = sx * h, sz * h
                s.box((px, y, pz), (0.33, 0.12, 0.33), IRON, (0.44, 0.40, 0.38), NEAR)
                for dy in (-0.032, 0.032):
                    s.tube((px - 0.185, y + dy, pz), (px + 0.185, y + dy, pz), 0.014, sides=6, mat=IRON, tint=(0.60, 0.55, 0.50), lods=NEAR)
                    s.tube((px, y + dy, pz - 0.185), (px, y + dy, pz + 0.185), 0.014, sides=6, mat=IRON, tint=(0.60, 0.55, 0.50), lods=NEAR)
    # Cruces reparadas con tablas empalmadas y chapas remachadas en 3 caras.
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
                s.box((pm.x, pm.y, pm.z - 0.015), (0.06, 0.21, 0.16), IRON, (0.48, 0.42, 0.38), NEAR)
        else:
            s.beam(pa, pb, 0.12, 0.21, "corrugated_grey", (0.72, 0.70, 0.66), NEAR)
            for t in (0.30, 0.56):
                pm = p0.lerp(p1, t)
                s.tube((pm.x, pm.y, pm.z - 0.10), (pm.x, pm.y, pm.z + 0.10), 0.016, sides=6, mat=IRON, lods=NEAR)
        s.pop()
    # Escalera metálica de mantenimiento por la cara frontal izquierda (-Z), siguiendo la inclinación de la torre.
    lx0, lx1 = -1.96, -1.60
    ly0, ly1 = 0.18, FLOOR - 0.18
    for dx in (-0.20, 0.20):
        s.tube((lx0 + dx, ly0, -half(ly0) - 0.18), (lx1 + dx, ly1, -half(ly1) - 0.18), 0.022, sides=6, mat=IRON, tint=(0.44, 0.42, 0.40), lods=BOTH)
    steps_n = 26
    for i in range(steps_n):
        t = (i + 0.5) / steps_n
        yy = lerp(ly0, ly1, t)
        xx = lerp(lx0, lx1, t)
        zz = -half(yy) - 0.18
        s.tube((xx - 0.20, yy, zz), (xx + 0.20, yy, zz), 0.013, sides=6, mat=IRON, tint=(0.54, 0.50, 0.46), lods=NEAR)
    for k in range(1, 5):
        yy = LEVEL * k - (0.30 if k < 4 else 0.24)
        t = (yy - ly0) / (ly1 - ly0)
        xx = lerp(lx0, lx1, t)
        for dx in (-0.20, 0.20):
            s.beam((xx + dx, yy, -half(yy) - 0.18), (xx + dx, yy, -half(yy) - 0.02), 0.03, 0.04, IRON, lods=NEAR)
    # Cañería eléctrica desde la base de la pata (+X, -Z) hasta el tablero en la pared frontal de la cabina.
    p_bot = Vector((FOOT + 0.16, 0.25, -FOOT - 0.04))
    p_top = Vector((HEAD + 0.16, FLOOR - 0.22, -HEAD - 0.04))
    s.tube(p_bot, p_top, 0.024, sides=7, mat=IRON, tint=(0.36, 0.38, 0.40), lods=BOTH)
    for i in range(8):
        pm = p_bot.lerp(p_top, (i + 0.5) / 8)
        s.box((pm.x - 0.02, pm.y, pm.z + 0.01), (0.09, 0.035, 0.07), IRON, (0.50, 0.46, 0.42), NEAR)
    # Caja de paso en la pata (y=1.45) y tablero exterior en la cabina.
    pm_box = p_bot.lerp(p_top, 0.115)
    s.box((pm_box.x + 0.04, pm_box.y, pm_box.z), (0.14, 0.26, 0.20), PAINT, (0.52, 0.54, 0.50), NEAR)
    s.tube(p_top, (2.22, FLOOR - 0.18, -2.46), 0.022, sides=6, mat=IRON, tint=(0.36, 0.38, 0.40), lods=NEAR)
    s.tube((2.22, FLOOR - 0.18, -2.46), (2.22, FLOOR + 1.48, -2.46), 0.022, sides=6, mat=IRON, tint=(0.36, 0.38, 0.40), lods=NEAR)
    s.box((2.22, FLOOR + 1.56, -2.47), (0.24, 0.32, 0.12), PAINT, (0.48, 0.50, 0.46), NEAR)
    # Cable aéreo al farol de abajo y caño hacia el reflector de la esquina.
    cable(s, (pm_box.x, pm_box.y + 0.10, pm_box.z), (1.1, 2.47, -3.45), 0.28, 0.010, 5, DARK, (0.16, 0.16, 0.18))
    cable(s, (2.10, FLOOR + 1.60, -2.47), (-2.38, FLOOR + 2.25, -2.47), 0.14, 0.010, 5, DARK, (0.16, 0.16, 0.18))
    cable(s, (-2.42, FLOOR + 0.55, -2.42), (-3.02, FLOOR + 0.95, -3.02), 0.12, 0.011, 4, DARK, (0.16, 0.16, 0.18))
    # Tensores de acero con anclajes en el suelo y tensores roscados (fuera de los caminos).
    ty = LEVEL * 3 - 0.30
    th = half(ty)
    for top_p, anc_p in (
        ((th, ty, -th), (6.75, 0.16, -4.55)),
        ((-th, ty, -th), (-7.15, 0.16, -1.55)),
        ((-th, ty, th), (-6.25, 0.16, 5.55)),
        ((th, ty, th), (6.85, 0.16, 2.15)),
    ):
        a, b = Vector(top_p), Vector(anc_p)
        cable(s, a, b, 0.08, 0.011, 4, IRON, (0.42, 0.42, 0.44), lods=BOTH)
        # Tensor roscado cerca del piso y estaca con bloque de hormigón.
        t0, t1 = b.lerp(a, 0.06), b.lerp(a, 0.14)
        s.tube(t0, t1, 0.026, sides=6, mat=IRON, tint=(0.56, 0.52, 0.48), lods=NEAR)
        s.box((anc_p[0], 0.10, anc_p[2]), (0.34, 0.24, 0.34), "concrete_mossy", s.tint(0.08, 0.85), NEAR)
        s.beam((anc_p[0], -0.10, anc_p[2]), b + (b - a).normalized() * 0.25, 0.045, 0.045, IRON, (0.48, 0.44, 0.40), NEAR)

# --- Escalera: cuatro tramos ida y vuelta, con descansos ------------------------------------------------------------------------
s.chunk("c01")
LANE = (0.575, 1.725)
for k in range(4):
    left = k % 2 == 0
    s_yaw = math.pi / 2 if left else -math.pi / 2
    x0 = 1.05 if left else -1.05
    # Baranda de los dos lados; la del medio la comparten los dos carriles.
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

# --- Piso de arriba: cabina y balcón, con la trampa de la escalera y dos pedazos caídos --------------------------------------------
s.chunk("c02")
WIDE = 3.62
HATCH = (-1.52, 1.05, 1.12, 2.30)
GAP = (2.46, WIDE, -1.35, 0.35)
CORNER = (-WIDE, -1.1, 2.46, WIDE)
SIDE = (-WIDE, -2.46, 0.9, 2.46)
deck(s, -WIDE, WIDE, -WIDE, WIDE, FLOOR, along="x", holes=(HATCH, GAP, CORNER, SIDE), solid=0.2, base=0.92)
for i in range(9):
    x = -WIDE + 0.12 + (2 * WIDE - 0.24) * i / 8
    z1 = 2.4 if x < -1.1 else WIDE
    if -1.6 < x < 1.1:
        for a, b in ((-WIDE, 1.08), (2.34, z1)):
            s.beam((x, FLOOR - 0.14, a), (x, FLOOR - 0.14, b), 0.09, 0.17, DARK, lods=BOTH)
    else:
        s.beam((x, FLOOR - 0.14, -WIDE), (x, FLOOR - 0.14, z1 if x > -2.5 else 0.9), 0.09, 0.17, DARK, lods=BOTH)
# El tablón que quedó cruzado sobre el agujero, y las puntas rotas.
s.beam((2.94, FLOOR - 0.005, -1.75), (2.98, FLOOR + 0.0, 0.75), 0.40, 0.05, PLANK, (1.0, 0.92, 0.78))
s.solid((2.96, FLOOR - 0.03, -0.5), (0.40, 0.10, 2.5))
s.beam((-3.3, FLOOR - 0.1, 0.9), (-3.15, FLOOR - 1.2, 1.35), 0.2, 0.05, PLANK, lods=NEAR)
s.beam((-1.2, FLOOR - 0.05, 2.9), (-1.7, FLOOR - 0.9, 3.0), 0.2, 0.05, PLANK, lods=NEAR)
for face in range(4):
    s.push(yaw=face * math.pi / 2)
    for x in (-HEAD, HEAD):
        s.beam((x, FLOOR - 1.35, -half(FLOOR - 1.35)), (x, FLOOR - 0.24, -WIDE + 0.12), 0.11, 0.13, DARK)
    s.pop()
# Baranda del balcón: sigue el borde y se corta en los agujeros.
E = WIDE - 0.06
rail(s, [(-E, 0.85), (-E, -E), (E, -E), (E, -1.4)], FLOOR, mids=2)
rail(s, [(E, 0.4), (E, E), (-1.05, E)], FLOOR, mids=2)
s.beam((E, FLOOR + 0.95, -1.4), (E - 0.15, FLOOR + 0.1, -0.6), 0.07, 0.07, DARK, lods=NEAR)
# Baranda de la trampa: por el lado del cuarto y por la punta baja.
rail(s, [(1.0, 1.08), (-1.56, 1.08), (-1.56, 2.30)], FLOOR, high=0.95)

with s.aside(155802):
    # Barroteado roto/faltante en la baranda del balcón, empalme improvisado y tablas astilladas.
    for x in (-3.25, -2.75, -1.95, -1.45, -0.55, 0.15, 0.95, 2.15, 3.05):
        if abs(x - (-1.45)) < 0.05:
            # Un barrote quebrado y caído hacia afuera.
            s.beam((x, FLOOR + 0.04, -E), (x + 0.08, FLOOR + 0.62, -E - 0.18), 0.035, 0.035, PLANK, s.tint(0.12, 0.88), NEAR)
        else:
            s.beam((x, FLOOR + 0.04, -E), (x, FLOOR + 0.96, -E), 0.034, 0.034, PLANK, s.tint(0.12, 0.84), NEAR)
    for z in (-3.05, -2.45, -1.75, -0.85, -0.15, 0.45):
        s.beam((-E, FLOOR + 0.04, z), (-E, FLOOR + 0.96, z), 0.034, 0.034, PLANK, s.tint(0.12, 0.84), NEAR)
    # Empalme de tabla clavada en la baranda rota del este.
    s.beam((E - 0.03, FLOOR + 0.92, -1.95), (E - 0.03, FLOOR + 0.96, -1.22), 0.03, 0.10, PLANK, (0.94, 0.86, 0.70), NEAR)
    # Lona de camuflaje/toldo colgada sobre la baranda frontal izquierda.
    cloth(
        s,
        lambda u, v: (
            lerp(-2.35, -0.85, u),
            FLOOR + 1.03 - 0.78 * v + 0.04 * math.sin(u * 8.0) * v,
            -E - 0.05 - 0.10 * math.sin(v * 3.1) - 0.04 * math.cos(u * 9.0) * v,
        ),
        8, 5, tint=(0.42, 0.46, 0.32), lods=BOTH,
    )
    # Objetos en el balcón (lados oeste y frente izquierdo, fuera del recorrido del tablón).
    ammo_box(s, -1.85, FLOOR, -2.68, 0.18)
    ammo_box(s, -1.52, FLOOR, -2.72, -0.12, tint=(0.30, 0.36, 0.24))
    ammo_box(s, -1.70, FLOOR + 0.22, -2.70, 0.08, open_lid=True)
    jerrycan(s, -2.62, FLOOR, -2.72, 0.28, tint=(0.64, 0.20, 0.16))
    jerrycan(s, -2.92, FLOOR, -2.64, -0.35, tint=(0.38, 0.44, 0.30))
    bucket(s, -2.95, FLOOR, -1.55, 0.8, rag_tint=(0.62, 0.28, 0.24))
    stool(s, -2.92, FLOOR, -2.12, 0.4)
    tin_can(s, -2.92, FLOOR + 0.46, -2.12, 0.10, 0.036, (0.76, 0.74, 0.66))
    bottle(s, -2.84, FLOOR + 0.46, -2.18, 0.23, 0.032, (0.44, 0.28, 0.16))
    coil(s, -3.02, FLOOR, -0.25, 0.26, 3, thick=0.022)
    # Cornamusa de madera en la baranda oeste donde se ata la soga de la polea.
    s.beam((-E + 0.04, FLOOR + 0.88, -0.72), (-E + 0.04, FLOOR + 0.88, -0.38), 0.045, 0.045, DARK, lods=NEAR)

s.chunk("c03")
C, TOP = 2.4, FLOOR + 2.55
RIDGE = TOP + 1.15
front = [(0.5, FLOOR + 1.0, 2.7, FLOOR + 2.0), (3.35, FLOOR, 4.35, FLOOR + 2.1)]
wide = [(0.6, FLOOR + 1.0, 2.2, FLOOR + 2.0), (2.6, FLOOR + 1.0, 4.2, FLOOR + 2.0)]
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
        s.box((sx * C, FLOOR + 1.2, sz * C), (0.16, 2.4, 0.16), DARK, lods=BOTH, step=3)
# Techo a dos aguas: tapa el balcón.
OVER = 3.80
fall = (RIDGE - TOP) / C
for i in range(7):
    x = -3.4 + 6.8 * i / 6
    for e in (-1, 1):
        s.beam((x, RIDGE - 0.02, 0), (x, RIDGE - fall * OVER - 0.02, e * OVER), 0.07, 0.13, DARK, lods=BOTH if i in (0, 3, 6) else NEAR)
for e in (-1, 1):
    for t in (0.12, 0.45, 0.78, 0.98):
        s.beam((-3.55, RIDGE + 0.07 - fall * OVER * t, e * OVER * t), (3.55, RIDGE + 0.07 - fall * OVER * t, e * OVER * t), 0.06, 0.06, DARK, lods=NEAR)
    tin_roof(s, (-3.6, RIDGE + 0.12, 0), (7.2, 0, 0), (0, -fall * OVER, e * OVER), rust=0.7, length=2.2, skip=((6, 1),) if e > 0 else ((1, 1),))
for i in range(4):
    x = -3.65 + 1.82 * i
    for e in (-1, 1):
        tin(s, (x, RIDGE + 0.19, 0), (0, -0.10, e * 0.22), (1.88, 0, 0), "corrugated_grey", s.tint(0.1, 0.8))
# Choque del techo en 4 escalones por faldón (2 en fila alta y 2 en fila baja), respetando las 2 chapas faltantes: (6, 1) en e>0 y (1, 1) en e<0.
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
    # Marcos salientes, postigos, cortinas de lona y tablas en ventanas de la cabina (sin bloquear raycast de x=-0.5).
    window_dressing(s, (-C + 0.5, -C), (-C + 2.7, -C), FLOOR + 1.0, FLOOR + 2.0, (0, -1), shutter_left=True, curtain=True)
    window_dressing(s, (-C + 1.2, C), (-C + 3.6, C), FLOOR + 1.1, FLOOR + 2.0, (0, 1), shutter_right=True, curtain=True, board=True)
    window_dressing(s, (-C, -C + 0.6), (-C, -C + 2.2), FLOOR + 1.0, FLOOR + 2.0, (-1, 0), shutter_left=True)
    window_dressing(s, (-C, -C + 2.6), (-C, -C + 4.2), FLOOR + 1.0, FLOOR + 2.0, (-1, 0), curtain=True, board=True)
    window_dressing(s, (C, -C + 0.6), (C, -C + 2.2), FLOOR + 1.0, FLOOR + 2.0, (1, 0), shutter_right=True)
    window_dressing(s, (C, -C + 2.6), (C, -C + 4.2), FLOOR + 1.0, FLOOR + 2.0, (1, 0), curtain=True)
    # Bisagras largas, aldaba, candado y umbral de la puerta de la cabina.
    s.box((-C + 3.85, FLOOR + 0.015, -C), (1.02, 0.03, 0.16), IRON, (0.48, 0.44, 0.40), NEAR)
    s.push(-C + 3.38, FLOOR, -C - 0.02, 1.95 + math.pi / 2 - 0.25)
    for hy in (0.32, 1.68):
        s.box((0.20, hy, -0.022), (0.38, 0.055, 0.016), IRON, (0.40, 0.36, 0.34), NEAR)
        s.tube((0.01, hy - 0.045, -0.026), (0.01, hy + 0.045, -0.026), 0.014, sides=6, mat=IRON, lods=NEAR)
    # Aldaba y manija del lado exterior.
    s.box((0.84, 1.02, -0.024), (0.14, 0.045, 0.018), IRON, (0.44, 0.40, 0.36), NEAR)
    s.box((0.88, 0.96, -0.038), (0.045, 0.062, 0.024), IRON, (0.58, 0.50, 0.34), NEAR)
    s.box((0.84, 1.00, 0.032), (0.03, 0.14, 0.045), IRON, (0.46, 0.42, 0.38), NEAR)
    s.pop()
    # Chapa remendada en sectores sanos del techo (sin tapar las 2 chapas faltantes de los tests) y tirante de peso.
    for px, e, sx_len, z0_t, z1_t in ((0.25, -1, 1.15, 0.22, 0.62), (-1.95, 1, 1.25, 0.35, 0.78)):
        p0 = Vector((px, RIDGE + 0.20 - fall * OVER * z0_t, e * OVER * z0_t))
        down = Vector((0.04, -fall * OVER * (z1_t - z0_t), e * OVER * (z1_t - z0_t)))
        tin(s, p0, (sx_len, 0, 0.03), down, "corrugated_grey", (0.76, 0.74, 0.70), NEAR)
        s.beam(p0 + Vector((-0.05, 0.04, 0)) + down * 0.5, p0 + Vector((sx_len + 0.05, 0.04, 0.03)) + down * 0.5, 0.06, 0.04, PLANK, (0.86, 0.78, 0.62), NEAR)
    # Canaleta de chapa en el alero frontal (-Z) con soportes y caño de bajada en la esquina oeste.
    gy = RIDGE - fall * OVER - 0.02
    gz = -OVER - 0.05
    s.box((0.0, gy - 0.035, gz), (7.15, 0.025, 0.11), IRON, (0.50, 0.48, 0.46), BOTH, step=3)
    for sz in (-0.052, 0.052):
        s.box((0.0, gy + 0.008, gz + sz), (7.15, 0.075, 0.016), IRON, (0.52, 0.48, 0.46), NEAR, step=3)
    for i in range(9):
        gx = -3.4 + 6.8 * i / 8
        s.box((gx, gy + 0.01, gz + 0.04), (0.024, 0.09, 0.14), IRON, (0.42, 0.40, 0.38), NEAR)
    # Bajada pluvial desde la canaleta rodeando por fuera el reflector y bajando por la pata (-X, -Z).
    s.tube((-3.52, gy - 0.03, gz), (-3.56, FLOOR - 0.18, -3.66), 0.040, sides=8, mat=IRON, tint=(0.48, 0.46, 0.44), lods=NEAR)
    s.tube((-3.56, FLOOR - 0.18, -3.66), (-2.62, FLOOR - 0.72, -2.62), 0.040, sides=8, mat=IRON, tint=(0.48, 0.46, 0.44), lods=NEAR)
    s.tube((-2.62, FLOOR - 0.72, -2.62), (-3.16, 0.45, -3.16), 0.040, sides=8, mat=IRON, tint=(0.48, 0.46, 0.44), lods=NEAR)
    s.tube((-3.16, 0.45, -3.16), (-3.32, 0.30, -3.32), 0.040, sides=8, mat=IRON, tint=(0.48, 0.46, 0.44), lods=NEAR)
    # Pararrayos en el hastial oeste (-X) con puntas y cable a tierra.
    s.tube((-2.35, RIDGE + 0.05, 0.0), (-2.35, RIDGE + 1.48, 0.0), 0.022, 0.008, sides=6, mat=IRON, tint=(0.56, 0.46, 0.36), lods=BOTH)
    for a in (0.0, 2.1, 4.2):
        s.tube((-2.35, RIDGE + 1.25, 0.0), (-2.35 + math.cos(a) * 0.16, RIDGE + 1.46, math.sin(a) * 0.16), 0.008, 0.003, sides=4, mat=IRON, tint=(0.58, 0.48, 0.36), lods=NEAR)
    cable(s, (-2.35, RIDGE + 0.18, 0.0), (-2.55, FLOOR + 0.15, 0.08), 0.06, 0.009, 4, IRON, (0.45, 0.42, 0.38))

# --- Adentro -----------------------------------------------------------------------------------------------------------------------
s.chunk("c04")
bunk(s, -1.88, FLOOR, -1.35, long=1.85, wide=0.8, blanket=(0.38, 0.44, 0.34))
table(s, -0.35, FLOOR, -1.98, w=1.7, d=0.62)
chair(s, -0.2, FLOOR, -1.25, 0.5)
s.push(-0.75, FLOOR + 0.78, -2.02, math.pi - 0.15)
s.box((0, 0.17, 0), (0.56, 0.34, 0.32), PAINT, (0.44, 0.50, 0.38), NEAR, step=1)
for q in (-0.17, 0.02):
    s.tube((q, 0.22, -0.16), (q, 0.22, -0.185), 0.055, sides=10, mat="glass_dirty", lods=NEAR)
for q in (-0.2, -0.1, 0.0, 0.1, 0.2):
    s.tube((q, 0.08, -0.16), (q, 0.08, -0.19), 0.022, sides=7, mat=DARK, lods=NEAR)
s.pop()
s.box((0.12, FLOOR + 0.79, -1.95), (0.42, 0.012, 0.30), CANVAS, (1.0, 0.98, 0.9), NEAR)
s.tube((0.38, FLOOR + 0.78, -1.86), (0.38, FLOOR + 0.88, -1.86), 0.04, sides=9, mat=PAINT, tint=(0.8, 0.8, 0.75), lods=NEAR)
# Estufita de tambor con el caño por el techo.
s.push(0.86, FLOOR, 0.62)
s.tube((0, 0.14, 0), (0, 0.72, 0), 0.20, sides=14, mat=IRON, tint=(0.62, 0.52, 0.48))
s.box((0, 0.012, 0), (0.7, 0.02, 0.7), IRON, (0.55, 0.5, 0.48), NEAR)
for a in (0.5, 2.6, 4.7):
    s.beam((math.cos(a) * 0.17, 0, math.sin(a) * 0.17), (math.cos(a) * 0.15, 0.18, math.sin(a) * 0.15), 0.035, 0.035, IRON, lods=NEAR)
s.box((0, 0.36, -0.195), (0.20, 0.18, 0.03), IRON, (0.4, 0.36, 0.34), NEAR)
s.tube((0, 0.72, 0), (0, 3.55, 0), 0.06, sides=8, mat=IRON, tint=(0.7, 0.6, 0.55), caps=False)
s.tube((0, 3.55, 0), (0, 3.68, 0), 0.13, 0.02, sides=9, mat=IRON, lods=NEAR)
s.solid((0, 0.4, 0), (0.42, 0.8, 0.42))
s.pop()
for i in range(7):
    s.beam((-2.30, FLOOR + 0.5, 0.42 + i * 0.045), (-2.30, FLOOR + 0.78 + 0.01 * (i % 2), 0.42 + i * 0.045), 0.018, 0.018, DARK, lods=NEAR)
s.box((-0.02, FLOOR + 2.22, -2.35), (1.1, 0.26, 0.015), PLANK, (1.0, 0.9, 0.7), NEAR)
s.box((-2.33, FLOOR + 1.45, 0.0), (0.015, 0.75, 0.50), CANVAS, (1.0, 0.96, 0.82), NEAR)
s.box((-2.318, FLOOR + 1.52, -0.05), (0.012, 0.16, 0.14), PAINT, (0.75, 0.20, 0.14), NEAR)
s.box((-2.2, FLOOR + 2.08, 1.5), (0.26, 0.03, 1.2), PLANK, lods=NEAR)
for i in range(5):
    s.tube((-2.2, FLOOR + 2.095, 1.05 + i * 0.2), (-2.2, FLOOR + 2.22, 1.05 + i * 0.2), 0.05, sides=8, mat=PAINT, tint=s.tint(0.3, 0.75), lods=NEAR)
s.tube((0.62, FLOOR, -2.1), (0.62, FLOOR + 0.42, -2.1), 0.15, sides=12, mat=PAINT, tint=(0.5, 0.55, 0.42), lods=NEAR)
s.lantern(0.2, FLOOR + 1.86, -0.4, reach=15.0)

with s.aside(155804):
    # --- Interior de la cabina: estantes, libros, mapas, botas, mochila, botiquín, ropa colgada, cafetera, cajones y catre ---
    # Estante alto sobre la ventana izquierda (-X, sobre y=FLOOR+2.10, pared ciega) con ménsulas, libros y frascos.
    s.box((-2.23, FLOOR + 2.12, -1.00), (0.24, 0.028, 1.38), PLANK, s.tint(0.10, 0.90), NEAR)
    for dz in (-1.52, -0.48):
        s.beam((-2.35, FLOOR + 1.98, dz), (-2.13, FLOOR + 2.11, dz), 0.026, 0.032, DARK, lods=NEAR)
    book_row(s, -2.23, FLOOR + 2.135, -1.52, math.pi / 2, count=7)
    bottle(s, -2.22, FLOOR + 2.135, -0.82, 0.25, 0.036, (0.28, 0.46, 0.24))
    tin_can(s, -2.22, FLOOR + 2.135, -0.68, 0.12, 0.044, (0.76, 0.66, 0.52))
    ammo_box(s, -2.22, FLOOR + 2.135, -0.48, 0.04, tint=(0.46, 0.32, 0.24))
    # Estantería doble en la pared trasera ciega (+Z, a la izquierda de la ventana).
    for sy in (FLOOR + 1.46, FLOOR + 1.84):
        s.box((-1.82, sy, 2.24), (0.94, 0.028, 0.24), PLANK, s.tint(0.10, 0.90), NEAR)
        for dx in (-0.34, 0.34):
            s.beam((-1.82 + dx, sy - 0.16, 2.35), (-1.82 + dx, sy - 0.01, 2.14), 0.026, 0.032, DARK, lods=NEAR)
    book_row(s, -2.14, FLOOR + 1.855, 2.24, 0.0, count=6)
    tin_can(s, -1.56, FLOOR + 1.855, 2.24, 0.11, 0.042, (0.72, 0.68, 0.56))
    bottle(s, -1.96, FLOOR + 1.475, 2.24, 0.24, 0.035, (0.44, 0.28, 0.16))
    tin_can(s, -1.78, FLOOR + 1.475, 2.24, 0.11, 0.040, (0.64, 0.28, 0.22))
    # Ménsulas para el estante existente en z=1.5 y una botella más.
    for dz in (1.05, 1.95):
        s.beam((-2.35, FLOOR + 1.96, dz), (-2.10, FLOOR + 2.07, dz), 0.026, 0.032, DARK, lods=NEAR)
    bottle(s, -2.20, FLOOR + 2.095, 2.02, 0.26, 0.038, (0.48, 0.30, 0.16))
    # Radio mejorada en la mesa: antena, micrófono, libreta abierta, mapas enrollados, cafetera y batería abajo.
    s.tube((-0.56, FLOOR + 1.12, -1.94), (-0.52, FLOOR + 1.88, -1.88), 0.007, 0.003, sides=5, mat=IRON, tint=(0.76, 0.76, 0.78), lods=NEAR)
    s.box((-0.42, FLOOR + 0.805, -1.86), (0.065, 0.04, 0.105), DARK, (0.20, 0.20, 0.22), NEAR)
    cable(s, (-0.52, FLOOR + 0.84, -1.88), (-0.42, FLOOR + 0.81, -1.86), 0.025, 0.006, 4, DARK, (0.15, 0.15, 0.15))
    # Cuaderno abierto, mapas enrollados y cafetera sobre el escritorio.
    s.box((-0.18, FLOOR + 0.795, -1.90), (0.16, 0.014, 0.22), CANVAS, (0.96, 0.94, 0.86), NEAR)
    s.box((-0.02, FLOOR + 0.795, -1.90), (0.16, 0.014, 0.22), CANVAS, (0.94, 0.91, 0.82), NEAR)
    for k, dz in enumerate((-2.16, -2.09)):
        s.tube((0.02, FLOOR + 0.805, dz), (0.42, FLOOR + 0.805, dz + 0.02 * k), 0.024, sides=8, mat=CANVAS, tint=(0.92, 0.88, 0.74), lods=NEAR)
    coffee_pot(s, -0.05, FLOOR + 0.78, -2.12, 0.6, tint=(0.24, 0.36, 0.46))
    # Batería de 12V con cables debajo de la mesa de radio.
    s.box((-0.82, FLOOR + 0.12, -2.02), (0.28, 0.24, 0.19), DARK, (0.20, 0.20, 0.22), NEAR)
    for dx, col in ((-0.08, (0.72, 0.18, 0.14)), (0.08, (0.16, 0.16, 0.18))):
        s.tube((-0.82 + dx, FLOOR + 0.24, -2.02), (-0.82 + dx, FLOOR + 0.275, -2.02), 0.014, sides=6, mat=IRON, tint=col, lods=NEAR)
        cable(s, (-0.82 + dx, FLOOR + 0.27, -2.02), (-0.75 + dx * 0.5, FLOOR + 0.78, -2.02), 0.08, 0.008, 4, DARK, col)
    # Notas y pines extra en el mapa de pared.
    s.box((-2.32, FLOOR + 1.18, 0.42), (0.012, 0.28, 0.22), CANVAS, (0.94, 0.90, 0.78), NEAR)
    for dy, dz in ((1.62, -0.10), (1.42, 0.12), (1.28, -0.14)):
        s.tube((-2.33, FLOOR + dy, dz), (-2.305, FLOOR + dy, dz), 0.014, sides=6, mat=PAINT, tint=(0.78, 0.18, 0.14), lods=NEAR)
    # Botiquín blanco con cruz roja en la pared +X junto a la puerta.
    s.box((2.30, FLOOR + 1.48, -2.06), (0.13, 0.34, 0.28), "plaster_damp", (0.92, 0.92, 0.88), NEAR)
    s.box((2.23, FLOOR + 1.48, -2.06), (0.012, 0.16, 0.045), PAINT, (0.78, 0.16, 0.14), NEAR)
    s.box((2.23, FLOOR + 1.48, -2.06), (0.012, 0.045, 0.16), PAINT, (0.78, 0.16, 0.14), NEAR)
    # Perchero y ropa/poncho colgado en la pared trasera (+Z, al este de la ventana).
    s.box((1.72, FLOOR + 1.72, 2.33), (0.76, 0.10, 0.03), DARK, lods=NEAR)
    for px in (1.46, 1.64, 1.82, 2.00):
        s.tube((px, FLOOR + 1.72, 2.32), (px, FLOOR + 1.74, 2.24), 0.014, sides=6, mat=DARK, lods=NEAR)
    cloth(
        s,
        lambda u, v: (
            1.64 + (u - 0.5) * (0.28 + 0.16 * v),
            FLOOR + 1.72 - 0.88 * v,
            2.26 - 0.07 * math.sin(u * 9.0) * v - 0.04 * v,
        ),
        6, 5, tint=(0.44, 0.46, 0.34), lods=NEAR,
    )
    cloth(
        s,
        lambda u, v: (
            1.96 + (u - 0.5) * 0.14,
            FLOOR + 1.72 - 0.62 * v,
            2.25 - 0.03 * math.sin(u * 7.0) * v,
        ),
        4, 4, tint=(0.56, 0.30, 0.24), lods=NEAR,
    )
    # Bultos extra sobre el catre, mochila apoyada, botas y baúl debajo (fuera de spot 1 en (-1.74, 0.42)).
    sleeping_bag(s, -1.88, FLOOR + 0.57, -0.78, math.pi / 2 + 0.12, tint=(0.54, 0.36, 0.26), rolled=True)
    chest(s, -1.86, FLOOR, -1.35, 0.64, 0.32, 0.42, 0.08, tint=(0.62, 0.56, 0.44), solid=False)
    backpack(s, -2.06, FLOOR, -0.26, 1.35)
    boots_pair(s, -1.28, FLOOR, -1.08, 0.65)
    # Cajón de provisiones en el rincón trasero este (+X, +Z), fuera de la trampa.
    chest(s, 1.98, FLOOR, 2.02, 0.62, 0.42, 0.44, -0.18, solid=False)
    tin_can(s, 1.94, FLOOR + 0.42, 1.98, 0.11, 0.04, (0.72, 0.68, 0.58))
    # Cafetera enlozada arriba de la estufa de tambor (desplazada del caño), balde de ceniza, atizador y leñita al costado.
    coffee_pot(s, 0.74, FLOOR + 0.72, 0.53, -0.6, tint=(0.62, 0.24, 0.20))
    bucket(s, 0.48, FLOOR, 0.78, 0.3, tint=(0.48, 0.46, 0.44))
    s.tube((0.64, FLOOR, 0.44), (0.72, FLOOR + 0.76, 0.52), 0.009, sides=5, mat=IRON, tint=(0.35, 0.34, 0.34), lods=NEAR)
    for k in range(4):
        s.tube((0.92 + k * 0.08, FLOOR + 0.045, 0.96), (0.94 + k * 0.08, FLOOR + 0.045, 1.32), 0.042, sides=6, mat="bark_log", lods=NEAR)

# --- Reflector en la esquina, pluma con roldana y mástil ------------------------------------------------------------------------------
s.push(-3.02, FLOOR, -3.02, math.pi / 4)
s.tube((0, 0, 0), (0, 1.0, 0), 0.07, sides=9, mat=IRON)
s.tube((0, 0, 0), (0, 0.05, 0), 0.22, sides=12, mat=IRON, lods=NEAR)
for e in (-1, 1):
    s.beam((e * 0.36, 0.98, 0), (e * 0.36, 1.42, 0), 0.05, 0.03, IRON)
s.beam((-0.38, 1.0, 0), (0.38, 1.0, 0), 0.05, 0.05, IRON)
s.push(0, 1.42, 0, 0, -math.pi / 2 - 0.30)
lathe(s, [(0.02, -0.30), (0.20, -0.24), (0.33, -0.05), (0.36, 0.16), (0.33, 0.16)], PAINT, 18, (0.52, 0.56, 0.44))
lathe(s, [(0.33, 0.13), (0.01, 0.10)], "lamp_glow", 18, (1, 1, 1), smooth=False)
lathe(s, [(0.37, 0.12), (0.37, 0.19), (0.33, 0.19)], IRON, 18, (0.8, 0.75, 0.7), NEAR)
s.pop()
s.lamp((0, 1.35, -0.55), 24.0, 0xFFE2A8)
s.solid((0, 0.85, 0), (0.6, 1.7, 0.6))
s.pop()
s.beam((-1.9, TOP + 0.15, -0.55), (-4.9, TOP - 0.05, -0.55), 0.13, 0.16, DARK)
s.beam((-2.45, FLOOR + 1.1, -0.55), (-4.1, TOP - 0.05, -0.55), 0.09, 0.10, DARK)
s.tube((-4.72, TOP - 0.28, -0.61), (-4.72, TOP - 0.28, -0.49), 0.15, sides=12, mat=IRON)
s.tube((-4.60, TOP - 0.28, -0.55), (-4.58, 1.0, -0.55), 0.016, sides=5, mat=PLANK, tint=(0.8, 0.7, 0.5), caps=False)
s.tube((-4.86, TOP - 0.28, -0.55), (-3.42, FLOOR + 0.9, -0.55), 0.016, sides=5, mat=PLANK, tint=(0.8, 0.7, 0.5), caps=False)
s.tube((2.6, RIDGE - 0.3, 0), (2.6, RIDGE + 3.4, 0), 0.05, 0.03, sides=8, mat=IRON)
for y, w in ((2.6, 0.75), (2.9, 0.6), (3.2, 0.45)):
    s.beam((2.6 - w, RIDGE + y, 0), (2.6 + w, RIDGE + y, 0), 0.03, 0.03, IRON, lods=BOTH)
for p in ((-3.3, RIDGE + 0.15, 0), (3.2, RIDGE - 1.9, 3.5), (3.2, RIDGE - 1.9, -3.5)):
    cable(s, (2.6, RIDGE + 2.3, 0), p, 0.05, 0.01, 3, lods=BOTH)


def flag(u, v):
    w = 0.10 * math.sin(u * 7 + v) * u
    return (2.6 + u * 1.15, RIDGE + 2.2 - v * 0.62 - 0.28 * u * u, w)


cloth(s, flag, 9, 5, tint=(0.62, 0.20, 0.15), keep=lambda u, v: not (u > 0.55 and abs(v - 0.5) < 0.12 + (u - 0.55) * 0.5))

with s.aside(155805):
    # Rejilla protectora y manija trasera del reflector.
    s.push(-3.02, FLOOR, -3.02, math.pi / 4)
    s.push(0, 1.42, 0, 0, -math.pi / 2 - 0.30)
    for ang in (0.0, math.pi / 2):
        ca, sa = math.cos(ang), math.sin(ang)
        s.tube((-ca * 0.34, 0.195, -sa * 0.34), (ca * 0.34, 0.195, sa * 0.34), 0.011, sides=5, mat=IRON, tint=(0.40, 0.38, 0.36), lods=NEAR)
    s.tube((-0.12, -0.28, 0.0), (-0.12, -0.37, 0.0), 0.012, sides=5, mat=IRON, lods=NEAR)
    s.tube((0.12, -0.28, 0.0), (0.12, -0.37, 0.0), 0.012, sides=5, mat=IRON, lods=NEAR)
    s.tube((-0.12, -0.37, 0.0), (0.12, -0.37, 0.0), 0.014, sides=5, mat=DARK, lods=NEAR)
    s.pop()
    s.pop()
    # Mejora de la pluma/polea: horquilla de hierro, gancho colgando y soga extra atada al balcón.
    for dz in (-0.09, 0.09):
        s.box((-4.72, TOP - 0.16, -0.55 + dz), (0.12, 0.28, 0.022), IRON, (0.44, 0.40, 0.38), NEAR)
    s.tube((-4.72, TOP - 0.28, -0.66), (-4.72, TOP - 0.28, -0.44), 0.026, sides=8, mat=IRON, tint=(0.6, 0.56, 0.52), lods=NEAR)
    s.box((-4.10, TOP - 0.06, -0.55), (0.24, 0.22, 0.18), IRON, (0.46, 0.42, 0.40), NEAR)
    # Gancho forjado y lazo en la punta baja de la soga.
    s.tube((-4.58, 1.02, -0.55), (-4.58, 0.86, -0.55), 0.024, sides=6, mat=IRON, tint=(0.52, 0.46, 0.42), lods=NEAR)
    s.beam((-4.58, 0.86, -0.55), (-4.50, 0.74, -0.55), 0.022, 0.022, IRON, (0.52, 0.46, 0.42), NEAR)
    s.beam((-4.50, 0.74, -0.55), (-4.60, 0.67, -0.55), 0.020, 0.020, IRON, (0.52, 0.46, 0.42), NEAR)
    s.beam((-4.60, 0.67, -0.55), (-4.66, 0.76, -0.55), 0.018, 0.018, IRON, (0.52, 0.46, 0.42), NEAR)
    cable(s, (-3.42, FLOOR + 0.90, -0.55), (-3.06, FLOOR + 0.10, -0.30), 0.08, 0.015, 4, PLANK, (0.80, 0.70, 0.50))
    # Veleta y anemómetro en el mástil + bajada coaxial al hastial.
    vy = RIDGE + 1.48
    s.beam((2.08, vy, 0.0), (3.14, vy, 0.0), 0.022, 0.022, IRON, (0.56, 0.52, 0.48), BOTH)
    s.box((3.04, vy + 0.02, 0.0), (0.24, 0.14, 0.015), PAINT, (0.72, 0.24, 0.18), BOTH)
    s.beam((2.16, vy + 0.06, 0.0), (2.02, vy, 0.0), 0.02, 0.02, IRON, lods=NEAR)
    s.beam((2.16, vy - 0.06, 0.0), (2.02, vy, 0.0), 0.02, 0.02, IRON, lods=NEAR)
    for a in (0.4, 2.5, 4.6):
        ex, ez = 2.6 + math.cos(a) * 0.24, math.sin(a) * 0.24
        s.tube((2.6, vy + 0.32, 0.0), (ex, vy + 0.32, ez), 0.010, sides=5, mat=IRON, lods=NEAR)
        s.tube((ex, vy + 0.27, ez), (ex, vy + 0.37, ez), 0.042, 0.036, sides=8, mat=PAINT, tint=(0.76, 0.74, 0.68), lods=NEAR)
    cable(s, (2.6, RIDGE + 2.55, 0.03), (2.42, TOP + 0.42, 0.15), 0.14, 0.010, 4, DARK, (0.18, 0.18, 0.20))

# --- Abajo: carpa rota, fogón, leña, letrina y la carga que se soltó --------------------------------------------------------------------
s.chunk("c05")
s.push(-5.6, 0, -3.6, 0.55)


def tent(side):
    def fn(u, v):
        z = -1.5 + 3.0 * u
        top = 1.85 - (0.95 * max(0.0, u - 0.45) ** 1.3 * 2) - 0.07 * math.sin(u * math.pi)
        x = side * (1.35 * v + 0.09 * math.sin(v * math.pi) * -1)
        y = lerp(top, 0.02, v) - 0.12 * math.sin(v * math.pi) * (0.6 + 0.6 * u) + 0.03 * noise.noise(Vector((u * 5, v * 4, side * 3)))
        return (x, y, z)
    return fn


OLIVE = (0.50, 0.53, 0.38)
cloth(s, tent(-1), 12, 8, tint=OLIVE)
cloth(s, tent(1), 12, 8, tint=[c * 0.94 for c in OLIVE], keep=lambda u, v: not (0.30 < u < 0.52 + 0.15 * v and 0.25 < v < 0.85))
s.beam((0, 0, -1.48), (0, 1.9, -1.48), 0.06, 0.06, DARK)
s.beam((0, 0, 1.40), (0.35, 0.95, 1.30), 0.06, 0.06, DARK, lods=NEAR)
s.beam((0, 1.86, -1.55), (0, 1.80, 0.1), 0.05, 0.05, DARK, lods=NEAR)
for e in (-1, 1):
    cable(s, (0, 1.85, -1.5), (e * 0.7, 0.02, -2.6), 0.03, 0.01, 2, PLANK, (0.8, 0.7, 0.5))
# Choque de la carpa: faldón izquierdo intacto, derecho partido alrededor de la rasgadura (z in [-0.50, 0.35], v in [0.25, 0.85]) y cumbrera escalonada.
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
s.box((0, 0.015, -0.1), (2.2, 0.03, 2.9), CANVAS, (0.42, 0.40, 0.32), BOTH, step=1.5)
s.spot((0, 0.03, -0.55), 0.0, 0)
with s.aside(155806):
    # Estacas de madera y vientos extra a los costados de la carpa.
    for e in (-1, 1):
        s.beam((e * 0.72, -0.05, -2.62), (e * 0.68, 0.22, -2.55), 0.032, 0.032, DARK, lods=NEAR)
        for gz in (-1.05, 0.15, 1.15):
            cable(s, (e * 1.32, 0.12, gz), (e * 1.72, 0.02, gz), 0.015, 0.008, 2, PLANK, (0.80, 0.72, 0.54))
            s.beam((e * 1.75, -0.04, gz), (e * 1.68, 0.20, gz), 0.028, 0.028, DARK, lods=NEAR)
    # Bolsas de dormir al fondo de la carpa (centradas bajo la cumbrera, lejos del spot 0 en z=-0.55) y equipo afuera.
    sleeping_bag(s, -0.34, 0.03, 0.42, 0.06, tint=(0.36, 0.44, 0.34))
    sleeping_bag(s, 0.28, 0.03, 0.26, math.pi / 2 - 0.12, tint=(0.54, 0.32, 0.24), rolled=True)
    backpack(s, -1.42, 0.0, -1.18, 0.85, tint=(0.44, 0.40, 0.30))
    boots_pair(s, -1.36, 0.0, -0.68, 1.15)
    storm_lantern(s, -1.12, 0.0, -1.52, lit=False)
s.pop()
campfire(s, -2.6, -6.2)
s.beam((-3.35, 0, -6.2), (-3.1, 1.15, -6.2), 0.05, 0.05, DARK, lods=NEAR)
s.beam((-1.85, 0, -6.2), (-2.1, 1.15, -6.2), 0.05, 0.05, DARK, lods=NEAR)
s.beam((-3.25, 1.08, -6.2), (-1.95, 1.08, -6.2), 0.04, 0.04, IRON, lods=NEAR)
s.tube((-2.6, 0.55, -6.2), (-2.6, 0.80, -6.2), 0.14, 0.16, sides=12, mat=IRON, tint=(0.4, 0.38, 0.37), lods=NEAR)
s.tube((-2.6, 0.80, -6.2), (-2.6, 1.08, -6.2), 0.008, sides=4, mat=IRON, lods=NEAR)
log(s, (-3.6, 0.2, -7.4), (-1.7, 0.2, -7.55), 0.2, 9)
s.solid((-2.65, 0.2, -7.48), (1.9, 0.4, 0.36), 0.08)
log(s, (-0.95, 0.2, -6.9), (-0.8, 0.2, -5.4), 0.2, 9)
s.solid((-0.88, 0.2, -6.15), (0.36, 0.4, 1.5), 0.1)
s.lantern(1.1, 2.05, -3.45, arm=(0.0, 0.5), reach=13.0)

with s.aside(155807):
    # Fogón con tercer palo de trípode, parrilla, cafetera, leña fina, platos, latas y botellas en los bancos.
    s.beam((-2.60, 0.0, -5.42), (-2.60, 1.18, -6.20), 0.045, 0.045, DARK, lods=NEAR)
    s.tube((-2.60, 0.79, -6.20), (-2.60, 0.83, -6.20), 0.165, 0.14, sides=12, mat=IRON, tint=(0.46, 0.44, 0.42), lods=NEAR)
    # Parrilla metálica sobre las piedras + cafetera enlozada.
    for dz in (-0.12, -0.06, 0.0, 0.06, 0.12):
        s.beam((-2.38, 0.19, -6.18 + dz), (-2.04, 0.19, -6.18 + dz), 0.012, 0.012, IRON, (0.36, 0.34, 0.32), NEAR)
    coffee_pot(s, -2.22, 0.20, -6.16, 2.1, tint=(0.24, 0.34, 0.44))
    # Montoncito de leña partida al costado del fogón.
    for k in range(5):
        s.tube((-3.68, 0.055 + (k // 3) * 0.085, -5.98 + (k % 3) * 0.095), (-3.22, 0.055 + (k // 3) * 0.085, -5.86 + (k % 3) * 0.095), 0.048, sides=6, mat="bark_log", lods=NEAR)
    # Platos de lata, botellas y conservas sobre los troncos-banco y un cajón-banqueta.
    s.tube((-2.25, 0.39, -7.45), (-2.25, 0.412, -7.45), 0.11, 0.125, sides=10, mat=PAINT, tint=(0.76, 0.78, 0.76), lods=NEAR)
    tin_can(s, -2.02, 0.39, -7.48, 0.10, 0.038, (0.72, 0.64, 0.50))
    bottle(s, -2.95, 0.39, -7.42, 0.25, 0.036, (0.28, 0.44, 0.22))
    bottle(s, -0.88, 0.39, -5.82, 0.24, 0.035, (0.48, 0.28, 0.16))
    tin_can(s, -0.92, 0.39, -6.08, 0.10, 0.038, (0.64, 0.30, 0.24))
    tin_can(s, -2.92, 0.0, -6.88, 0.10, 0.040, (0.76, 0.72, 0.62), lying=0.7)
    bottle(s, -1.62, 0.0, -5.58, 0.25, 0.036, (0.26, 0.42, 0.22), lying=-0.4)
    chest(s, -1.55, 0.0, -7.08, 0.48, 0.38, 0.38, 0.35, solid=False)
    # Mesa de mapas detrás del parapeto de bolsas, con radio, farol visual, mapa y taburete.
    table(s, 3.35, 0.0, -4.25, w=1.28, d=0.68, h=0.78, yaw=-0.22, solid=True)
    s.push(3.35, 0.78, -4.25, -0.22)
    s.box((-0.14, 0.008, 0.02), (0.62, 0.012, 0.44), CANVAS, (0.96, 0.92, 0.78), NEAR)
    for dx, dz in ((-0.38, -0.15), (0.12, 0.18)):
        stone(s, (dx, 0.03, dz), (0.07, 0.045, 0.06), "rock_quarry", cuts=1, lods=NEAR)
    field_radio(s, 0.34, 0.0, -0.06, -0.35, lit=True)
    storm_lantern(s, -0.46, 0.0, -0.16, lit=True)
    tin_can(s, -0.28, 0.0, 0.20, 0.09, 0.035, (0.30, 0.42, 0.50))
    s.pop()
    stool(s, 3.12, 0.0, -3.52, 0.4)
    ammo_box(s, 2.52, 0.0, -5.08, 0.48)
    ammo_box(s, 2.56, 0.21, -5.05, 0.32, tint=(0.30, 0.36, 0.24))
    jerrycan(s, 4.42, 0.0, -5.08, -0.35, tint=(0.36, 0.42, 0.28))
    # Generador portátil en la base este con bidones y cable grueso hasta la pata de la torre.
    portable_generator(s, 4.05, 0.0, -1.35, 0.18)
    jerrycan(s, 4.58, 0.0, -2.14, 0.42, tint=(0.66, 0.20, 0.16))
    jerrycan(s, 4.24, 0.0, -2.28, -0.22, tint=(0.38, 0.44, 0.30))
    # Cable grueso negro del generador a la cañería de la pata (+X, -Z).
    pts_gen = [(3.62, 0.36, -1.52), (3.44, 0.025, -1.96), (3.24, 0.025, -2.48), (3.16, 0.025, -2.96), (3.16, 0.28, -3.04)]
    for p0, p1 in zip(pts_gen, pts_gen[1:]):
        s.tube(p0, p1, 0.017, sides=6, mat=DARK, tint=(0.14, 0.14, 0.16), lods=BOTH)

s.chunk("c06")
firewood(s, 5.4, 0.6, math.pi / 2 + 0.05, long=2.6, high=1.15)
stump(s, 5.9, -1.9, 0.32, 0.45, axe=True)
for i in range(7):
    a = R.uniform(0, 6.28)
    x, z = 5.7 + math.cos(a) * R.uniform(0.6, 1.1), -1.9 + math.sin(a) * R.uniform(0.6, 1.1)
    s.tube((x, 0.06, z), (x + math.cos(a * 3) * 0.4, 0.07, z + math.sin(a * 3) * 0.4), 0.07, sides=5, mat="bark_log", lods=NEAR)
# Letrina, con la puerta colgando.
s.push(5.6, 0, 5.2, 0.7 + math.pi / 2, roll=0.045)
w, d, h = 0.62, 0.65, 2.1
plank_wall(s, (-w, -d), (w, -d), 0.02, h + 0.18, [(0.14, 0, 1.10, 1.95)], wide=0.16)
plank_wall(s, (-w, d), (w, d), 0.02, h - 0.08, wide=0.16)
plank_wall(s, (-w, -d), (-w, d), 0.02, h, wide=0.16)
plank_wall(s, (w, -d), (w, d), 0.02, h, wide=0.16)
tin(s, (-w - 0.15, h + 0.30, -d - 0.25), (2 * w + 0.3, 0, 0), (0, -0.34, 2 * d + 0.5))
s.solid((0, h + 0.15, 0), (2 * w + 0.2, 0.2, 2 * d + 0.4))
s.box((0, 0.24, 0.36), (2 * w - 0.06, 0.48, 0.5), PLANK, lods=NEAR)
s.solid((0, 0.24, 0.36), (2 * w - 0.06, 0.48, 0.5))
s.tube((0, 0.48, 0.34), (0, 0.486, 0.34), 0.14, sides=12, mat=DARK, tint=(0.15, 0.14, 0.13), lods=NEAR)
s.plank_door((-w + 0.16, -d - 0.02), 0.92, 1.88, 2.2, y=0.06)
s.pop()
# La carga que se soltó de la pluma: cajones reventados y la soga.
chest(s, -4.7, 0, -0.35, 0.95, 0.6, 0.6, 0.5, broken=True, solid=False)
s.solid((-4.7, 0.2, -0.35), (0.9, 0.4, 0.6), 0.5)
chest(s, -5.5, 0, 0.45, 0.7, 0.5, 0.5, -0.3)
chest(s, -5.42, 0.5, 0.5, 0.55, 0.36, 0.4, 0.4)
coil(s, -4.0, 0, 0.6, 0.30, 3)
for i in range(9):
    a = R.uniform(0, 6.28)
    q = R.uniform(0.5, 1.2)
    s.tube((-4.7 + math.cos(a) * q, 0.045, -0.35 + math.sin(a) * q), (-4.7 + math.cos(a) * q + 0.08, 0.045, -0.35 + math.sin(a) * q + 0.07), 0.045, sides=8, mat=PAINT, tint=(0.8, 0.76, 0.66), lods=NEAR)
s.drum(4.7, 3.3, tint=(0.44, 0.50, 0.38))
s.drum(5.1, 2.75, tint=(0.55, 0.28, 0.2))
# Parapeto de bolsas mirando al camino.
for k in range(3):
    for i in range(6 - k):
        a = -0.62 + (i + k * 0.5) * 0.235
        sandbag(s, 3.6 + math.sin(a) * 2.4, k * 0.20, -4.4 - math.cos(a) * 2.4 + 0.6, -a + R.uniform(-0.08, 0.08))
for i in range(3):
    a = -0.62 + (0.5 + i * 2) * 0.235
    s.solid((3.6 + math.sin(a) * 2.4, 0.32, -3.8 - math.cos(a) * 2.4), (1.16, 0.64, 0.38), -a)

with s.aside(155808):
    # Herramientas (pala, pico, maza), tendedero con ropa y cartel rústico "VIGIA" en la entrada.
    tool_shovel(s, 2.74, 0.0, -3.14, 0.65, lean=0.18)
    tool_pickaxe(s, 5.10, 0.0, -0.34, 1.35, lean=0.22)
    tool_hammer(s, 5.66, 0.0, -2.14, -0.45, tilt=0.35)
    ammo_box(s, -4.35, 0.0, 0.28, -0.45)
    jerrycan(s, -4.85, 0.0, 0.92, 0.85, tint=(0.62, 0.22, 0.16), lying=True)
    # Cartel rústico "VIGIA" con flecha al costado derecho del acceso (fuera del recorrido de entrada).
    rustic_sign(s, 2.05, -7.20, 0.28, "VIGIA")
    # Tendedero con ropa colgada detrás de la torre.
    p_a, p_b = Vector((-3.55, 0.0, 4.45)), Vector((-0.35, 0.0, 5.40))
    for p, lean in ((p_a, 0.06), (p_b, -0.08)):
        s.tube((p.x, -0.15, p.z), (p.x + lean, 1.92, p.z + lean), 0.055, 0.045, sides=6, mat="bark_log", lods=BOTH)
    cable(s, (p_a.x + 0.06, 1.80, p_a.z + 0.06), (p_b.x - 0.08, 1.80, p_b.z - 0.08), 0.16, 0.008, 6, PLANK, (0.80, 0.72, 0.56), lods=BOTH)
    line_dir = (p_b - p_a).normalized()
    line_nrm = Vector((-line_dir.z, 0, line_dir.x))
    for t0, w_g, h_g, tint_g in ((0.20, 0.44, 0.66, (0.36, 0.46, 0.56)), (0.50, 0.36, 0.54, (0.72, 0.66, 0.52)), (0.76, 0.42, 0.62, (0.58, 0.30, 0.24))):
        y_top = 1.80 - 0.16 * 4 * t0 * (1 - t0)
        c_g = p_a.lerp(p_b, t0)
        cloth(
            s,
            lambda u, v, c_g=c_g, w_g=w_g, h_g=h_g, y_top=y_top: (
                c_g + line_dir * ((u - 0.5) * w_g)
                + line_nrm * (0.04 * math.sin(u * 6.0 + v * 3.0) * v + 0.05 * v)
                + Vector((0, y_top - h_g * v, 0))
            ),
            5, 4, tint=tint_g, lods=NEAR,
        )
        for du in (-w_g * 0.38, w_g * 0.38):
            pin = c_g + line_dir * du
            s.box((pin.x, y_top + 0.02, pin.z), (0.018, 0.055, 0.018), PLANK, (0.90, 0.80, 0.60), NEAR)
    # Cerco rústico perimetral con postes inclinados y tramos caídos (visual, sin bloquear caminos).
    fence_runs = [
        ([(6.9, -3.1), (7.6, 0.2), (7.4, 3.6)], {1}),
        ([(3.2, 7.2), (0.1, 7.7), (-3.2, 7.1), (-6.1, 5.1)], {1}),
        ([(-7.4, 1.9), (-7.6, -1.1)], set()),
    ]
    for pts, fallen in fence_runs:
        for i, (px, pz) in enumerate(pts):
            if i == 1 and pts[0][0] == 3.2:
                # Poste caído en el pasto.
                log(s, (px - 0.5, 0.07, pz), (px + 0.75, 0.07, pz + 0.35), 0.075, 6, lods=NEAR)
            else:
                s.tube((px, -0.15, pz), (px + s.rng.uniform(-0.10, 0.10), s.rng.uniform(1.05, 1.32), pz + s.rng.uniform(-0.10, 0.10)), 0.082, 0.068, sides=6, mat="bark_log", lods=BOTH)
        for j, (a, b) in enumerate(zip(pts, pts[1:])):
            if j in fallen:
                # Vara caída al suelo en diagonal.
                s.tube((a[0], 0.45, a[1]), (b[0], 0.06, b[1]), 0.042, 0.036, sides=5, mat="bark_log", lods=NEAR)
            else:
                for ry in (0.48, 0.92):
                    s.tube((a[0], ry, a[1]), (b[0], ry + s.rng.uniform(-0.08, 0.06), b[1]), 0.042, 0.036, sides=5, mat="bark_log", lods=BOTH if ry > 0.7 else NEAR)
    # Basura, escombros de madera, chapas dobladas y chatarra dispersa.
    debris_planks = [
        (-4.9, 1.35, 0.95, 0.4), (-4.2, 1.65, 1.15, -0.6), (-1.9, 3.65, 1.25, 0.9),
        (4.1, 3.85, 0.85, 0.3), (6.3, -0.85, 1.10, -0.8), (1.4, 4.95, 1.30, 0.2),
        (-5.8, 3.15, 0.95, 1.1), (6.2, -3.95, 1.05, -0.5), (-3.1, -3.45, 0.85, 0.7),
    ]
    for dx, dz, dl, dyaw in debris_planks:
        s.push(dx, 0.025, dz, dyaw, roll=s.rng.uniform(-0.05, 0.05))
        s.box((0, 0, 0), (dl, 0.04, 0.19), PLANK, s.tint(0.14, 0.84), NEAR, step=2)
        s.pop()
    for sx, sz, syaw, mat_t in ((-5.2, 2.2, 0.6, "corrugated_rust"), (3.8, 4.6, -0.4, "corrugated_grey"), (6.5, 1.4, 1.2, "corrugated_rust"), (-2.2, 5.8, -0.9, "corrugated_rust")):
        s.push(sx, 0.04, sz, syaw, tilt=0.06)
        tin(s, (-0.45, 0.0, -0.55), (0.90, 0.0, 0.0), (0.0, 0.03, 1.10), mat_t, lods=NEAR)
        s.pop()
    # Chatarra chica (latas, caños viejos) cerca del acopio y los tambores.
    for cx, cz in ((-4.6, 1.15), (-5.2, -0.95), (4.35, 3.72), (5.55, 2.45), (-2.4, 3.4)):
        tin_can(s, cx, 0.0, cz, 0.10, 0.04, s.tint(0.2, 0.68), lying=s.rng.uniform(0, 3.14))
    s.tube((4.15, 0.04, 3.55), (4.85, 0.05, 4.10), 0.036, sides=6, mat=IRON, tint=(0.50, 0.42, 0.36), lods=NEAR)
    # --- Entorno (~9 m): piedras y matas de pasto seco / maleza sin invadir camino de entrada ni spots ---
    rock_spots = [
        (-3.45, -2.55, 0.38), (3.55, -2.55, 0.36), (-3.55, 3.45, 0.42), (3.50, 3.45, 0.40),
        (-7.1, 0.6, 0.52), (-6.8, 3.5, 0.46), (-4.5, 6.2, 0.55), (-1.4, 7.2, 0.48),
        (2.4, 6.8, 0.52), (6.4, 6.2, 0.44), (7.5, 2.4, 0.50), (7.2, -1.6, 0.46),
        (6.4, -4.9, 0.52), (4.9, -6.7, 0.42), (-4.2, -7.8, 0.44), (-7.5, -2.9, 0.48),
        (2.6, -7.5, 0.34), (7.8, -0.4, 0.42), (-5.6, 5.9, 0.45), (0.8, 6.5, 0.36),
    ]
    for rx, rz, rk in rock_spots:
        stone(s, (rx, rk * 0.22, rz), (rk, rk * s.rng.uniform(0.55, 0.78), rk * s.rng.uniform(0.75, 1.05)), "rock_quarry", cuts=1, yaw=s.rng.uniform(0, 3.14), lods=NEAR)
    tuft_spots = [
        # Alrededor de las 4 zapatas y borde de la torre.
        (-3.55, -3.45), (-2.45, -3.55), (3.55, -3.45), (2.48, -3.48),
        (-3.55, 3.50), (-2.55, 3.45), (3.52, 3.52), (2.55, 3.48),
        (-3.45, 0.95), (-3.50, -1.45), (3.52, 0.45), (3.45, 1.95),
        # Cerca del campamento, carpa, fogón, leñera y parapeto (sin tocar caminos).
        (-7.35, -3.45), (-7.20, -4.65), (-6.45, -2.05), (-4.55, -2.25),
        (-3.85, -5.45), (-3.95, -7.25), (-1.95, -8.15), (1.75, -6.45),
        (2.65, -6.95), (4.65, -6.55), (5.75, -5.25), (6.55, -3.55),
        (6.45, -1.05), (6.15, 1.45), (6.35, 3.45), (6.95, 4.95),
        # Arco trasero y borde oeste (~5 a 8.5 m).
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
