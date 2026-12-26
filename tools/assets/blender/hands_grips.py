"""Los agarres: cómo se cierra la mano alrededor de cada mango. Los dedos giran en sus articulaciones hasta tocar.
El mango es el eje Y del origen y el frente, −Z, como las armas. En el juego, (x, y, z) = (c, b, −a) del marco de la mano."""
import math

import numpy as np

from hands_body import unit

FINGERS = ("index", "middle", "ring", "pinky")
# Cuánto abre cada dedo hacia el pulgar con la mano cerrada, en grados.
CLOSED = {"index": 3.0, "middle": 0.5, "ring": -3.0, "pinky": -7.0}
# Lo que la mano abierta ya trae de doblez: los agarres se escriben contando desde el dedo derecho.
REST = (3.0, 18.0, 6.0)


def turn_about(axis, angle):
    x, y, z = unit(axis)
    c, s = math.cos(angle), math.sin(angle)
    k = np.array(((0, -z, y), (z, 0, -x), (-y, x, 0)))
    return np.eye(3) + s * k + (1 - c) * (k @ k)


class Handle:
    """Mango de corte ovalado o de caja redondeada, a lo largo de Y del juego. `bottom` y `top`: hasta dónde llega."""

    def __init__(self, hx, hz, round_=0.010, bottom=-9.0, top=9.0):
        self.half, self.r, self.bottom, self.top = np.array((hx, hz)), min(round_, hx, hz), bottom, top

    def field(self, g):
        q = np.abs(np.stack([g[..., 0], g[..., 2]], axis=-1)) - (self.half - self.r)
        flat = np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(axis=-1), 0) - self.r
        return np.maximum(flat, np.maximum(g[..., 1] - self.top, self.bottom - g[..., 1]))


class Pose:
    """`yaw`: cuánto rodea la palma al mango; `along`: qué parte de la palma lo toca, desde la muñeca; `across`: corrimiento
    a lo ancho de la palma; `tilt`: cuánto cruza el mango la palma; `thumb`: dónde va la yema del pulgar y `reach`, cuánto se
    esfuerza por llegar; `seat`: en un puño, cuánto queda entre el mango y la carne del nudillo del medio (la palma se aplasta lo que haga falta). `fixed`: dedos con ángulos puestos a mano; `limit`: hasta dónde se cierran."""

    def __init__(self, handle, yaw=12.0, along=0.075, across=0.0, tilt=0.0, fixed=None, limit=None, thumb=None, press=0.0012, reach=3, behind=False, seat=None):
        self.handle, self.yaw, self.along, self.across, self.tilt = handle, yaw, along, across, tilt
        self.fixed, self.limit, self.thumb, self.press, self.reach, self.behind, self.seat = fixed or {}, limit or {}, thumb, press, reach, behind, seat


LIMIT = (95, 110, 72)
POSES = {
    # Pistola: el índice en el gatillo y el pulgar estirado sobre el costado izquierdo.
    "pistol": Pose(Handle(0.0165, 0.0265), yaw=-14, along=0.078, tilt=16, reach=5, seat=0.005, behind=True, fixed={"index": (30, 62, 34)}, thumb=(-0.026, 0.034, -0.050)),
    # Empuñadura redonda, de caño.
    "grip": Pose(Handle(0.0195, 0.0195), yaw=-14, along=0.078, tilt=16, reach=5, seat=0.005, behind=True, fixed={"index": (28, 52, 28)}, thumb=(-0.028, 0.028, -0.046)),
    # Garganta de una culata: el pulgar la cruza por arriba, bien por debajo de las miras.
    "stock": Pose(Handle(0.0205, 0.0250, 0.018), yaw=0, along=0.080, tilt=60, reach=5, seat=0.015, fixed={"index": (10, 24, 14)}, thumb=(-0.032, 0.022, 0.002)),
    # Mango grueso (piedra, antorcha, arco) y fino (martillo, hacha, machete): en diagonal por la palma, como se empuña de verdad.
    "tool": Pose(Handle(0.0215, 0.0225, 0.020), yaw=-12, along=0.080, tilt=34, reach=5, seat=0.005, thumb=(-0.046, 0.018, -0.012)),
    "tool_thin": Pose(Handle(0.0130, 0.0190, 0.011), yaw=-12, along=0.086, tilt=34, reach=5, seat=0.005, thumb=(-0.038, 0.018, -0.012)),
    # Guardamano, desde abajo: la palma abierta y los dedos subiendo por el costado.
    "guard": Pose(Handle(0.0185, 0.0255, 0.014), yaw=4, along=0.082, tilt=46, limit={n: (62, 44, 28) for n in FINGERS}, thumb=(-0.006, 0.076, 0.034)),
    # La otra mano en una pistola: rodea por adelante los dedos de la primera, con el pulgar estirado sobre el costado.
    "cup": Pose(Handle(0.0300, 0.0400, 0.022), yaw=-24, along=0.082, tilt=8, reach=5, seat=0.004, thumb=(-0.044, 0.055, -0.030)),
    # Un asta que va para adelante, casi en línea con el antebrazo: la lanza.
    "shaft": Pose(Handle(0.0170, 0.0170, 0.016), yaw=-6, along=0.084, tilt=58, reach=5, seat=0.005, thumb=(-0.036, 0.030, -0.004)),
    # La piedra: los dedos la rodean por adelante y el pulgar la cruza del lado del ojo.
    "rock": Pose(Handle(0.0310, 0.0350, 0.026, -0.070, 0.070), yaw=-12, along=0.080, tilt=32, reach=5, seat=0.004, thumb=(-0.040, 0.030, 0.006)),
    # Tres dedos enganchando la cuerda.
    "draw": Pose(Handle(0.0030, 0.0030), yaw=0, along=0.122, fixed={"index": (24, 74, 40), "middle": (26, 78, 42), "ring": (30, 78, 44), "pinky": (56, 74, 40)}, thumb=(-0.030, 0.030, 0.020)),
    # Una hoja: los dedos estirados por debajo y el pulgar por arriba del borde.
    "sheet": Pose(Handle(0.0060, 0.0900, 0.0050), yaw=0, along=0.160, fixed={n: (1, 5, 2) for n in FINGERS}, thumb=(-0.017, 0.034, 0.064)),
    # Algo apoyado sobre la palma, con los dedos que lo contienen.
    "cradle": Pose(Handle(0.0300, 0.0420, 0.012), yaw=0, along=0.086, tilt=30, limit={"index": (30, 38, 24), "middle": (34, 40, 26), "ring": (40, 44, 28), "pinky": (46, 46, 30)}, thumb=(-0.012, 0.040, 0.050)),
    # Mano vacía, floja.
    "relaxed": Pose(Handle(0.0180, 0.0180), yaw=10, along=0.080, fixed={"index": (46, 62, 30), "middle": (56, 70, 34), "ring": (62, 74, 36), "pinky": (64, 74, 36)}, thumb=(-0.034, 0.030, -0.034)),
}


def solve(body, pose):
    """Por hueso, la deformación 4×4 en el marco de la mano, y la mano puesta sobre el mango. Al final, cuánto falta."""
    base = np.array(((0, 0, 1), (0, 1, 0), (-1, 0, 0)), dtype=np.float64)
    turned = turn_about((0, 1, 0), math.radians(pose.yaw)) @ turn_about((1, 0, 0), math.radians(pose.tilt)) @ base
    # Se arrima en la dirección del dorso hasta que la palma apoya; en un puño, hasta que el nudillo queda a `seat`.
    p = body.points
    skin = p[(p[:, 0] > 0.018) & (p[:, 0] < 0.112) & (p[:, 2] < 0.0) & (np.abs(p[:, 1]) < 0.047)]
    if pose.behind or pose.reach >= 5:
        # El pulgar se corre: su base no frena al mango.
        skin = skin[~((skin[:, 1] > 0.018) & (skin[:, 0] < 0.080))]
    away = turned @ np.array((0.0, 0.0, 1.0))
    start = -(turned @ np.array((pose.along, pose.across, 0.0)))
    lift = 0.0
    # Alcanza con que apoye la carne: se hunde un par de milímetros. En un puño manda el nudillo.
    knuckle, flesh = turned @ body.chains["middle"][0] + start, body.radii["middle"][0]
    if pose.seat is None:
        rests = lambda up: np.quantile(pose.handle.field(skin @ turned.T + start + away * up), 0.03) >= -pose.press  # noqa: E731
    else:
        rests = lambda up: pose.handle.field(knuckle + away * up) - flesh >= pose.seat  # noqa: E731
    while lift < 0.12 and not rests(lift):
        lift += 0.0005
    place = start + away * lift
    to_game = lambda q: np.asarray(q) @ turned.T + place  # noqa: E731

    def finger(name, angles):
        points = body.chains[name]
        way = points[1] - points[0]
        now = math.degrees(math.atan2(way[1], way[0]))
        total, at, frames, out = turn_about((0, 0, 1), math.radians(CLOSED[name] - now)), points[0].copy(), [], [points[0].copy()]
        axis = np.cross(unit((way[0], way[1], 0.0)), (0, 0, -1.0))
        for i in range(3):
            total = total @ turn_about(axis, math.radians(angles[i]))
            frames.append((total.copy(), at - total @ points[i]))
            at = at + total @ (points[i + 1] - points[i])
            out.append(at.copy())
        return frames, out

    def gaps(name, out):
        """Por falange, los metros que la separan del mango a lo largo de su carne (negativo = se mete)."""
        radii, found = body.radii[name], []
        for i in range(3):
            t = np.linspace(0.30, 0.92, 6)
            line = to_game(out[i] * (1 - t[:, None]) + out[i + 1] * t[:, None])
            found.append(pose.handle.field(line) - (radii[i] * (1 - t) + radii[i + 1] * t))
        return found

    def wrap(name, top):
        """Rodea el mango: busca los ángulos con los que apoyan las tres falanges, y no solo la yema."""

        def cost(x):
            if (x < 0).any() or (x > top).any():
                return 9.0
            total = 0.0
            for gap, weight in zip(gaps(name, finger(name, x - REST)[1]), (0.7, 1.0, 1.0)):
                total += weight * max(float(gap.min()), 0.0) + 0.25 * float(np.maximum(gap, 0).mean()) + 12 * float(np.maximum(-gap - pose.press, 0).max())
            # La última acompaña a la del medio, como los tendones.
            return total + 0.00006 * abs(x[2] - 0.6 * x[1])

        rng = np.random.default_rng(3)
        top = np.asarray(top, dtype=np.float64)
        best, least = top * 0.5, 99.0
        for size, tries in ((30.0, 500), (12.0, 250), (5.0, 200), (2.0, 150), (0.8, 100)):
            centre = best.copy()
            for _ in range(tries):
                x = np.clip(centre + rng.normal(0, size, 3), 0, top)
                now = cost(x)
                if now < least:
                    best, least = x, now
        return best - REST

    frames, tubes = {}, {}
    for name in FINGERS:
        if name in pose.fixed:
            angles = [v - r for v, r in zip(pose.fixed[name], REST)]
        else:
            angles = wrap(name, pose.limit.get(name, LIMIT))
        frames[name], tubes[name] = finger(name, angles)

    points, radii = body.chains["thumb"], body.radii["thumb"]
    target = np.array(pose.thumb if pose.thumb is not None else (-0.03, 0.03, -0.02))
    rng = np.random.default_rng(7)
    rest = [unit(points[i + 1] - points[i]) for i in range(3)]
    hinge = unit(np.cross(rest[0], (0.35, -0.55, -0.75)))

    def thumb(x):
        total = turn_about((1, 0, 0), x[0]) @ turn_about((0, 1, 0), x[1]) @ turn_about((0, 0, 1), x[2])
        at, out, moved = points[0].copy(), [points[0].copy()], []
        bend = turn_about(rest[0], x[5]) @ hinge
        for i in range(3):
            if i:
                total = total @ turn_about(bend, x[2 + i])
            moved.append((total.copy(), at - total @ points[i]))
            at = at + total @ (points[i + 1] - points[i])
            out.append(at.copy())
        return moved, out

    others = []
    for name in FINGERS:
        t = np.linspace(0, 1, 7)[:, None]
        for i in range(3):
            r = body.radii[name]
            others.append(np.concatenate([tubes[name][i] * (1 - t) + tubes[name][i + 1] * t, r[i] * (1 - t) + r[i + 1] * t], axis=1))
    others = np.concatenate(others)

    def cost(x):
        if abs(x[5]) > 0.6 or x[3] < -0.2 or x[3] > 0.95 or x[4] < -0.25 or x[4] > 1.1:
            return 9.0
        out = thumb(x)[1]
        t = np.linspace(0.0, 1.0, 9)
        total = float(np.linalg.norm(to_game(out[3]) - target)) * pose.reach + 0.010 * float(np.abs(x[:3]).sum())
        # La base del pulgar no gira más que esto sin romperse.
        total += 0.6 * float(np.maximum(np.abs(x[:3]) - 0.62, 0).sum())
        total += 0.004 * abs(x[3] - 0.25) + 0.004 * abs(x[4] - 0.3) + 0.003 * abs(x[5])
        for i in range(3):
            line = out[i] * (1 - t[:, None]) + out[i + 1] * t[:, None]
            r = radii[i] * (1 - t) + radii[i + 1] * t
            if i or not pose.behind:
                total += 30 * float(np.maximum(r * (0.75 if i == 0 else 1) - pose.handle.field(to_game(line)) - pose.press, 0).max())
            if i:
                gap = np.linalg.norm(line[:, None] - others[None, :, :3], axis=-1) - r[:, None] - others[None, :, 3]
                total += 30 * float(np.maximum(-gap - 0.0012, 0).max())
        return total

    best, least = np.array((0.0, 0.0, 0.0, 0.2, 0.3, 0.0)), 99.0
    for size, tries in ((0.6, 1500), (0.35, 420), (0.2, 420), (0.1, 420), (0.05, 420), (0.025, 420), (0.012, 420)):
        centre = best.copy()
        for _ in range(tries):
            x = centre + rng.normal(0, size, 6)
            now = cost(x)
            if now < least:
                best, least = x, now
    frames["thumb"] = thumb(best)[0]

    whole = np.eye(4)
    whole[:3, :3], whole[:3, 3] = turned, place
    out = {"hand": whole, "forearm": whole}
    for name, parts in frames.items():
        for i, (spin, shift) in enumerate(parts):
            m = np.eye(4)
            m[:3, :3], m[:3, 3] = spin, shift
            out[f"{name}_{i + 1}"] = whole @ m
    return out, least
