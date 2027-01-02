"""Cuentas para pintar punto por punto, con numpy: texturas proyectadas en metros, ruido y el relieve que sale de una altura."""
import numpy as np


def linear(x):
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, k):
    k = k[:, None] if np.ndim(a) == 2 or np.ndim(b) == 2 or np.shape(a) == (3,) else k
    return np.asarray(a) * (1 - k) + np.asarray(b) * k


def luma(img):
    return img.mean(axis=-1)


def sample(img, u, v):
    h, w = img.shape[:2]
    x, y = np.mod(u, 1) * w - 0.5, np.mod(v, 1) * h - 0.5
    i, j = np.floor(x).astype(np.int32), np.floor(y).astype(np.int32)
    fx, fy = (x - i)[:, None], (y - j)[:, None]
    a, b, c, d = (img[(j + q) % h, (i + p) % w] for q, p in ((0, 0), (0, 1), (1, 0), (1, 1)))
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def cast(img, p, n, size, grain=None, shift=0.0):
    """Textura proyectada por los tres ejes, en metros. `grain`: por que eje corre la veta (el alto de la foto)."""
    w = np.abs(n) ** 4 + 1e-6
    w /= w.sum(1, keepdims=True)
    out = 0
    for a in range(3):
        b, c = [i for i in range(3) if i != a]
        if b == grain:
            b, c = c, b
        out = out + w[:, a:a + 1] * sample(img, p[:, b] / size + a * 0.37 + shift, p[:, c] / size + a * 0.19 + shift * 1.7)
    return out


lattice = np.random.default_rng(1266).random((64, 64, 64)).astype(np.float32)


def grain_noise(p, freq, seed=0, octaves=4):
    """Ruido de valor, de 0 a 1. `freq` puede ser distinta por eje."""
    total, weight, amp = 0, 0, 1.0
    q = p * np.asarray(freq, np.float32) + seed * 7.31
    for _ in range(octaves):
        i = np.floor(q).astype(np.int32)
        f = q - i
        f = f * f * (3 - 2 * f)
        value = 0
        for dx in (0, 1):
            for dy in (0, 1):
                for dz in (0, 1):
                    k = np.abs(1 - dx - f[:, 0]) * np.abs(1 - dy - f[:, 1]) * np.abs(1 - dz - f[:, 2])
                    value = value + k * lattice[(i[:, 0] + dx) & 63, (i[:, 1] + dy) & 63, (i[:, 2] + dz) & 63]
        total, weight, amp = total + value * amp, weight + amp, amp * 0.5
        q = q * 2.03 + 11.7
    return np.clip((total / weight - 0.5) * 1.7 + 0.5, 0, 1)


def slope(h, p, cover):
    """Cuanto sube `h` por metro, por columna y por fila; en los bordes de cada isla, nada."""
    out = []
    for axis in (1, 0):
        step = np.linalg.norm(np.roll(p, -1, axis) - np.roll(p, 1, axis), axis=2)
        rise = np.roll(h, -1, axis) - np.roll(h, 1, axis)
        inside = cover & np.roll(cover, -1, axis) & np.roll(cover, 1, axis)
        usual = np.median(step[inside][::97])
        good = inside & (step > 1e-7) & (step < usual * 6)
        out.append(np.where(good, rise / np.maximum(step, 1e-7), 0))
    return out


def weathered(color, p, n, ao, grey, keep, contrast=1.25):
    """La piedra de un escaneo llevada a la del mundo: al gris `grey`, con `keep` de su propio color, liquen arriba y humedad al pie. Z es el alto, en metros."""
    flat = color.mean(1, keepdims=True)
    color = (color * keep + flat * (1 - keep)) * grey / flat.mean()
    color = grey * np.power(np.clip(color / grey, 0.02, 6), contrast)
    damp = grain_noise(p, 0.55, 3)[:, None]
    color *= 0.82 + 0.36 * damp
    # Liquen: costras claras donde da el sol, y la humedad que sube del suelo.
    crust = smooth(0.60, 0.70, grain_noise(p, 2.2, 5, 5)) * smooth(0.1, 0.6, n[:, 2] + 0.25)
    color = mix(color, color * 0.35 + np.array((0.30, 0.31, 0.25)) * 0.65, crust * 0.55)
    foot = smooth(0.9, -0.1, p[:, 2] + (damp[:, 0] - 0.5) * 0.9)
    color = color * (1 - 0.42 * foot[:, None]) * np.array((1.0, 1.0, 0.97))
    return np.clip(color, 0.004, 0.8) * (0.38 + 0.62 * ao)[:, None]


def unlit(color, n):
    """Le saca a un escaneo la luz con que se lo fotografio: lo que su claridad depende de hacia donde mira cada punto."""
    light = np.log(np.maximum(color.mean(1), 1e-4))
    some = slice(None, None, max(1, len(light) // 200000))
    fit = np.linalg.lstsq(np.concatenate([np.ones((len(n), 1), np.float32), n], 1)[some], light[some], rcond=None)[0]
    return color * np.exp(-(n @ fit[1:]))[:, None]
