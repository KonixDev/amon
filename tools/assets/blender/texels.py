"""Que punto del cuerpo le toca a cada pixel de una textura."""
import math

import numpy as np


def texels(side, uv, corners, spots, values, spill=2.5):
    """`values[corners]` repartido sobre el desplegado `uv[spots]`: tabla de `side` x `side`, y donde hay algo.

    `spill` = pixeles que se pasa del borde de cada isla, para que el mipmap no traiga lo de al lado."""
    out = np.full((side, side, values.shape[1]), np.nan, np.float32)
    for face, spot in zip(corners, spots):
        flat = uv[list(spot)] * side
        for k in range(1, len(face) - 1):
            a, b, c = flat[0], flat[k], flat[k + 1]
            area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
            if abs(area) < 1e-6:
                continue
            x0, y0 = np.maximum(np.minimum(np.minimum(a, b), c) - 3, 0).astype(int)
            x1, y1 = np.minimum(np.maximum(np.maximum(a, b), c) + 4, side).astype(int)
            gx, gy = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
            v = ((gx - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (gy - a[1])) / area
            w = ((b[0] - a[0]) * (gy - a[1]) - (gx - a[0]) * (b[1] - a[1])) / area
            slack = spill / math.sqrt(abs(area))
            value = values[face[0]] * (1 - v - w)[..., None] + values[face[k]] * v[..., None] + values[face[k + 1]] * w[..., None]
            block = out[y0:y1, x0:x1]
            # Lo de adentro manda sobre el borde de la cara de al lado.
            inner = (v >= 0) & (w >= 0) & (v + w <= 1)
            fill = (v > -slack) & (w > -slack) & (v + w < 1 + slack) & (inner | np.isnan(block[..., 0]))
            block[fill] = value[fill]
    known = ~np.isnan(out[..., 0])
    return np.nan_to_num(out, nan=-9), known


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def blur(x, radius):
    for axis in (0, 1):
        for _ in range(2):
            pad = [(radius + 1, radius) if a == axis else (0, 0) for a in range(x.ndim)]
            total = np.cumsum(np.pad(x, pad, mode="edge"), axis, dtype=np.float64)
            n = x.shape[axis]
            x = ((np.take(total, np.arange(n) + 2 * radius + 1, axis) - np.take(total, np.arange(n), axis)) / (2 * radius + 1)).astype(np.float32)
    return x


def clouds(side, cell, seed):
    """Ruido suave que se repite, entre 0 y 1."""
    rng = np.random.default_rng(seed)
    total, weight = np.zeros((side, side), np.float32), 0.0
    for octave in range(4):
        n = cell * 2 ** octave
        grid = rng.random((n, n), np.float32)
        t = np.arange(side) / side * n
        i, f = t.astype(int) % n, (t % 1).astype(np.float32)
        f = f * f * (3 - 2 * f)
        rows = grid[i] * (1 - f)[:, None] + grid[(i + 1) % n] * f[:, None]
        total += (rows[:, i] * (1 - f) + rows[:, (i + 1) % n] * f) * 0.5 ** octave
        weight += 0.5 ** octave
    return total / weight
