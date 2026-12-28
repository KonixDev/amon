"""Los clips de los animales. Cada uno devuelve cuadros a `FPS`; los que se repiten cierran solos (el ultimo cuadro es el primero)."""
import math

import numpy as np

from animals_rig import X, Y, Z, ease, spin, wave

FPS = 24


def clips(kind, rig, skin, source):
    """`source` = `walk` y `run` del archivo original, ya en este esqueleto. Devuelve nombre -> (cuadros, velocidad en m/s)."""
    S = rig.size
    head, chest = rig.at["head"], rig.at["chest"]
    deer, boar, wolf, bear = kind in ("stag", "doe"), kind == "boar", "wolf" in kind, "bear" in kind
    middle = np.array([rig.rest[0][0] * 0 + rig.rest[chest][0], 0.0, 0.0])
    front = np.mean([rig.rest[rig.legs[l][1]] for l in ("fL", "fR")], axis=0)
    back = np.mean([rig.rest[rig.legs[l][1]] for l in ("rL", "rR")], axis=0)
    snout = int(np.argmax(skin.points[:, 1]))
    out = {}

    def loop(name, seconds, make, speed=0.0):
        n = max(2, round(seconds * FPS))
        frames = [make(i / n) for i in range(n)]
        out[name] = (frames + [frames[0].copy()], speed)

    def once(name, seconds, make):
        n = max(2, round(seconds * FPS))
        out[name] = ([make(i / n) for i in range(n + 1)], 0.0)

    def nod(pose, neck, at_head=0.0, yaw=0.0):
        """Baja (negativo) o sube el cuello, la cabeza aparte, y mira a un costado."""
        pose.bend(rig.neck, X, neck)
        pose.bend(head, X, at_head)
        if yaw:
            pose.bend(rig.neck, Z, yaw * 0.6)
            pose.bend(head, Z, yaw * 0.4)
        return pose

    def trim(pose, t, swing=0.05, lift=0.0, flick=0.0):
        """Cola y orejas, que nunca estan quietas. `lift` positivo levanta la cola."""
        pose.bend(rig.tail, X, -lift)
        pose.bend(rig.tail, Y, swing * wave(t))
        for side, sign in (("L", 1), ("R", -1)):
            jerk = flick * math.exp(-((t * 7 - (2.2 if side == "L" else 4.6)) ** 2) * 6)
            pose.bend(rig.ears[side], Z, sign * jerk)
        return pose

    def crouch(pose, down, pitch=0.0, forward=0.0):
        """Baja el lomo; `pitch` negativo = el pecho mas abajo que las ancas."""
        pose.move += np.array([0, forward, -down])
        if pitch:
            pose.tilt(X, pitch, np.array([middle[0], rig.rest[0][1], rig.rest[0][2]]) + pose.move)
        return pose

    def muzzle(pose):
        world, at = pose.solve()
        # El hocico va pegado a la cabeza.
        return at[head] + world[head] @ (skin.points[snout] - rig.rest[head])

    breath = lambda t: 0.006 * S * wave(t)

    def gape(pose, angle):
        """Baja la mandibula."""
        return pose.bend(rig.at["jawbone"], X, -max(0.0, angle))

    # --- quieto -------------------------------------------------------------------------------------------------
    def idle(t):
        p = crouch(rig.pose(), 0.01 * S - breath(t * 2))
        nod(p, -0.10 + 0.03 * wave(t), -0.02 + 0.03 * wave(t, 0.2), 0.10 * wave(t, 0.1))
        return trim(p, t, 0.10, 0.0, 0.5).plant()
    loop("idle", 4.0, idle)

    def alert(t):
        p = crouch(rig.pose(), -0.004 * S - breath(t * 3))
        nod(p, 0.16 if deer else 0.10, -0.12 if deer else -0.05, 0.05 * wave(t))
        return trim(p, t, 0.02, 0.25 if deer else 0.12, 0.25).plant()
    loop("alert", 2.4, alert)

    # --- pastar u olfatear: cuanto hace falta bajar se busca hasta que el hocico llega al suelo -------------------
    def graze_pose(t, amount):
        # cuello, cabeza (positivo: el hocico sigue mirando adelante), cuanto se agacha y cuanto baja el pecho
        reach = (-1.70, 0.80, 0.05, 0.14)
        if boar:
            reach = (-0.50, -0.10, 0.12, 0.10)
        elif wolf:
            reach = (-1.05, 0.62, 0.10, 0.12)
        elif bear:
            reach = (-0.85, 0.25, 0.10, 0.14)
        p = crouch(rig.pose(), reach[2] * S * amount - breath(t), -reach[3] * amount, 0.02 * S * amount)
        nod(p, reach[0] * amount, reach[1] * amount, 0.12 * wave(t))
        return p
    low = 0.3
    while low < 1.8 and muzzle(graze_pose(0, low))[2] > 0.035 * S + 0.01:
        low += 0.01
    print("GRAZE", kind, round(low, 2))
    def graze(t):
        p = graze_pose(t, low - 0.025 - 0.025 * wave(t * 4))
        p.bend(head, X, 0.05 * wave(t * 4, 0.25))
        gape(p, 0.07 + 0.07 * wave(t * 4))
        return trim(p, t, 0.14, 0.05, 0.6).plant(stay=0.01)
    loop("graze", 4.0, graze)

    # --- andar --------------------------------------------------------------------------------------------------
    def pace_of(frames, seconds, ground):
        """Sin patinar: lo que barre cada pata hacia atras, en la parte de la vuelta (`ground`) que pasa apoyada."""
        feet = np.array([[f.solve()[1][rig.legs[l][1]][1] for l in ("fL", "fR", "rL", "rR")] for f in frames])
        return float((feet.max(0) - feet.min(0)).mean() / (ground * seconds))

    def stretch(pose, at, turn, l, k, down=0.0):
        """Alarga la zancada de una pata alrededor de su lugar."""
        home = rig.rest[rig.legs[l][1]]
        goal = np.array([at[0], home[1] + (at[1] - home[1]) * k, home[2] * 0.9 + max(0.0, at[2] - home[2] * 0.9)])
        return pose.reach(l, goal, turn, stay=0.008)

    def resample(frames, n, legs=None, delay=0.0, pose=None):
        """Los mismos cuadros repartidos en `n`; las patas de adelante, corridas `delay` vueltas."""
        m = len(frames) - 1
        made = []
        for i in range(n):
            base = blend(frames, i / n * m)
            if delay:
                other = blend(frames, ((i / n + delay) % 1) * m)
                for leg in ("fL", "fR"):
                    chain, foot, rest = rig.legs[leg]
                    for b in [*chain, foot, *rest]:
                        base.turn[b] = other.turn[b]
            made.append(pose(base, i / n) if pose else base)
        return made + [made[0].copy()]

    def feet_of(pose):
        world, at = pose.solve()
        return {l: (at[rig.legs[l][1]], world[rig.legs[l][1]]) for l in ("fL", "fR", "rL", "rR")}

    def lift_out(frames):
        """La punta del pie se inclina al despegar y se mete en el suelo: sube todo el clip por igual, que no se note."""
        low = min(np.sort(skin(f)[:, 2])[8] for f in frames[:-1])
        for f in {id(f): f for f in frames}.values():
            f.move[2] -= min(0.0, low) * 0.8

    walk, run = source["walk"], source["run"]
    # La cabeza acompaña el paso, pero mira adelante.
    walk_time = {"stag": 1.10, "doe": 1.05, "boar": 0.86, "bear": 1.30, "polar_bear": 1.35}.get(kind, 0.92)
    n = round(walk_time * FPS)
    frames = resample(walk, n, pose=lambda p, t: skin.settle(trim(p, t, 0.06)))
    out["walk"] = (frames, pace_of(frames, n / FPS, 0.60))

    # Al trote van en diagonal: la mano de un lado con la pata del otro, y un rebote por cada par.
    trot_time = {"stag": 0.66, "doe": 0.62, "boar": 0.50, "bear": 0.84, "polar_bear": 0.88}.get(kind, 0.58)
    n = round(trot_time * FPS)
    def bounce(p, t):
        feet = feet_of(p)
        p.move[2] += 0.018 * S * wave(t * 2) - 0.03 * S
        nod(p, 0.04 * wave(t * 2, 0.3))
        if wolf:
            p.bend(rig.tail, X, 0.25)
        for l, (at, turn) in feet.items():
            stretch(p, at, turn, l, 1.42)
        return p
    frames = resample(walk, n, delay=source["trot_delay"], pose=bounce)
    lift_out(frames)
    out["trot"] = (frames, pace_of(frames, n / FPS, 0.44))

    run_time = {"stag": 0.50, "doe": 0.48, "boar": 0.42, "bear": 0.62, "polar_bear": 0.66}.get(kind, 0.44)
    n = max(10, round(run_time * FPS))
    def gallop(p, t):
        p.bend(rig.tail, X, 0.55 if wolf else -0.15)
        # Jadea con cada tranco.
        gape(p, (0.20 if wolf else 0.12 if bear else 0.05) + 0.05 * wave(t))
        if bear:
            nod(p, 0.22, 0.06)
        return p
    frames = resample(run, n, pose=gallop)
    lows = min(np.sort(skin(f)[:, 2])[5] for f in frames)
    for f in frames:
        f.move[2] -= lows
    out["run"] = (frames, pace_of(frames, n / FPS, 0.26))

    if wolf:
        # Acechar: el paso, lento, con el lomo bajo y la cabeza a la altura del lomo.
        n = round(1.5 * FPS)
        def stalk(p, t):
            feet = feet_of(p)
            crouch(p, 0.16 * S, -0.02)
            nod(p, -0.62, 0.46, 0.05 * wave(t))
            p.bend(rig.tail, X, 0.55)
            for l, (at, turn) in feet.items():
                stretch(p, at, turn, l, 1.0)
            return p
        frames = resample(walk, n, pose=stalk)
        lift_out(frames)
        out["stalk"] = (frames, pace_of(frames, n / FPS, 0.66))

    # --- nadar: el juego pone el pecho a la altura del agua. Las patas reman abajo y la cabeza va afuera. -----------
    n = round(1.05 * walk_time * FPS)
    def swim(p, t):
        p.tilt(X, 0.10 + 0.02 * wave(t * 2), rig.rest[chest] + p.move)
        nod(p, 0.12 if deer else 0.34, -0.10 if deer else -0.22, 0.05 * wave(t))
        p.move[2] += 0.012 * S * wave(t * 2)
        for leg, phase in (("fL", 0.0), ("fR", 0.5), ("rL", 0.25), ("rR", 0.75)):
            # Estira hacia atras empujando y vuelve plegada.
            chain, foot, _ = rig.legs[leg]
            tall = [b for b in chain if "clavicle" not in rig.names[b]]
            back = max(0.0, wave(t, phase))
            p.bend(tall[0], X, 0.30 * wave(t, phase + 0.25) + (0.25 if leg[0] == "f" else -0.10))
            p.bend(tall[1:], X, (-0.75 if leg[0] == "f" else 0.55) * back)
            p.bend(foot, X, -0.4 * back)
        p.bend(rig.tail, X, 0.35)
        gape(p, 0.06 + 0.04 * wave(t) if wolf or bear else 0.0)
        return p
    out["swim"] = (resample(walk, n, pose=swim), 0.0)

    # --- avisar -------------------------------------------------------------------------------------------------
    if boar:
        def threat(t):
            # Dos golpes de pezuña por vuelta, con la cabeza baja.
            p = crouch(rig.pose(), 0.05 * S, -0.09, -0.02 * S)
            nod(p, -0.26, 0.02, 0.10 * wave(t))
            k = (t * 2) % 1
            dig = math.sin(math.pi * min(k / 0.7, 1)) if k < 0.7 else 0.0
            gape(p, 0.10 + 0.08 * wave(t * 2, 0.4))
            sweep = 0.16 * S * (ease(0.0, 0.25, k) - 2 * ease(0.3, 0.62, k) + ease(0.7, 1.0, k))
            up = 0.12 * S * max(0.0, math.sin(math.pi * min(k / 0.36, 1)))
            trim(p, t, 0.10, 0.7, 0.3)
            return p.plant(lift={"fR": (0, sweep, up + 0.0 * dig)}, stay=0.01)
        loop("threat", 1.6, threat)
    elif bear:
        def threat(t):
            # Parado en dos patas: gira sobre las ancas, las manos cuelgan adelante y ruge.
            p = rig.pose()
            hips = np.array([middle[0], np.mean([rig.rest[rig.legs[l][0][0]][1] for l in ("rL", "rR")]), np.mean([rig.rest[rig.legs[l][0][0]][2] for l in ("rL", "rR")])])
            p.tilt(X, 1.18 + 0.03 * wave(t), hips)
            p.move += np.array([0.0, -0.10 * S, 0.02 * S + breath(t)])
            roar = 0.5 - 0.5 * math.cos(2 * math.pi * t)
            nod(p, -0.62 + 0.20 * roar, -0.45 + 0.25 * roar, 0.16 * wave(t * 2))
            gape(p, 0.14 + 0.52 * roar + 0.03 * wave(t * 12))
            p.plant("rL rR", stay=0.01)
            for side, sign in (("L", 1), ("R", -1)):
                chain, foot, _ = rig.legs["f" + side]
                p.bend(chain[0], X, -0.55 + 0.12 * wave(t, 0.1 * sign))
                p.bend(chain[0], Y, sign * 0.10)
                p.bend(chain[1], X, 0.75 + 0.10 * wave(t, 0.2))
                p.bend(foot, X, -0.55)
            return p
        loop("threat", 2.4, threat)
    elif wolf:
        def threat(t):
            p = crouch(rig.pose(), 0.09 * S - breath(t * 4), -0.10, -0.03 * S)
            nod(p, -0.42, 0.30 + 0.02 * wave(t * 6), 0.06 * wave(t))
            gape(p, 0.24 + 0.08 * wave(t) + 0.025 * wave(t * 9))
            return trim(p, t, 0.03, 0.55).plant(lift={"fL": (-0.03 * S, 0.05 * S, 0), "fR": (0.03 * S, 0.02 * S, 0)}, stay=0.01)
        loop("threat", 1.6, threat)
    else:
        def threat(t):
            p = crouch(rig.pose(), 0.03 * S, -0.05)
            nod(p, -0.85, -0.10, 0.12 * wave(t))
            k = (t * 2) % 1
            up = 0.16 * S * math.sin(math.pi * min(k / 0.4, 1)) if k < 0.4 else 0.0
            return trim(p, t, 0.05, 0.2, 0.4).plant(lift={"fL": (0, 0, up)}, stay=0.01)
        loop("threat", 1.8, threat)

    # --- pegar --------------------------------------------------------------------------------------------------
    def strike(t):
        back_off, hit, home = ease(0.0, 0.28, t), ease(0.25, 0.50, t), ease(0.55, 1.0, t)
        wind, thrust = back_off * (1 - hit), hit * (1 - home)
        p = rig.pose()
        # La boca se abre antes de llegar y se cierra con el golpe.
        bite = ease(0.02, 0.26, t) * (1 - ease(0.40, 0.52, t))
        gape(p, (0.62 if wolf else 0.45 if bear else 0.22 if boar else 0.05) * bite)
        if bear:
            # Zarpazo: levanta la derecha y la baja cruzada.
            crouch(p, 0.05 * S * wind + 0.04 * S * thrust, 0.08 * wind - 0.05 * thrust, 0.12 * S * thrust - 0.05 * S * wind)
            nod(p, 0.05 * wind - 0.10 * thrust, 0, 0.22 * wind - 0.25 * thrust)
            p.plant("fL rL rR", stay=0.01)
            foot = rig.rest[rig.legs["fR"][1]]
            goal = foot + S * (np.array([0.22, 0.10, 0.62]) * wind + np.array([-0.20, 0.52, 0.36]) * thrust)
            return p.reach("fR", goal, spin(X, 0.5 * wind - 0.7 * thrust), stay=0.008)
        if boar:
            crouch(p, 0.06 * S * wind, -0.10 * wind + 0.06 * thrust, 0.20 * S * thrust - 0.05 * S * wind)
            nod(p, -0.30 * wind + 0.42 * thrust, 0.15 * thrust, 0.30 * thrust - 0.10 * wind)
        elif deer:
            crouch(p, 0.05 * S * back_off * (1 - home), -0.06 * back_off * (1 - home), 0.18 * S * thrust - 0.06 * S * wind)
            nod(p, -1.0 * back_off * (1 - home), -0.35 * wind + 0.25 * thrust)
        else:
            crouch(p, 0.12 * S * wind - 0.02 * S * thrust, -0.08 * wind + 0.12 * thrust, 0.26 * S * thrust - 0.08 * S * wind)
            nod(p, -0.40 * wind + 0.10 * thrust, 0.30 * wind - 0.35 * thrust, 0.16 * thrust)
            p.bend(rig.tail, X, -0.4 * thrust)
        step = 0.10 * S * thrust
        return p.plant(lift={"fL": (0, step, 0.05 * S * math.sin(math.pi * min(1, t / 0.6)) if t < 0.6 else 0), "fR": (0, step, 0)}, stay=0.01)
    once("attack", 0.62, strike)

    if wolf:
        def howl(t):
            p = crouch(rig.pose(), 0.03 * S - breath(t * 2), 0.07)
            nod(p, 0.42 + 0.03 * wave(t), 0.62 + 0.05 * wave(t, 0.15), 0.05 * wave(t))
            gape(p, 0.30 + 0.05 * wave(t, 0.15))
            for side in "LR":
                p.bend(rig.ears[side], X, 0.4)
            p.bend(rig.tail, X, 0.05)
            return p.plant(stay=0.01)
        loop("howl", 3.0, howl)

    # --- echado -------------------------------------------------------------------------------------------------
    trunk = (np.abs(skin.points[:, 1] - (front[1] + back[1]) / 2) < 0.16 * S) & (np.abs(skin.points[:, 0] - middle[0]) < 0.14 * S)
    belly = np.percentile(skin.points[trunk, 2], 4)

    def rest(t):
        # Sobre la panza: las patas de atras plegadas al costado; las manos, adelante (lobo y oso) o dobladas abajo.
        p = rig.pose()
        p.move[2] -= belly * (0.90 if wolf else 0.98)
        nod(p, (-0.05 if deer else -0.30) + 0.03 * wave(t), 0.05 if deer else 0.20, 0.08 * wave(t))
        for leg in ("fL", "fR", "rL", "rR"):
            chain, low, _ = rig.legs[leg]
            foot = rig.rest[low]
            side = np.sign(foot[0] - middle[0])
            tall = [b for b in chain if "clavicle" not in rig.names[b]]
            if leg[0] == "r":
                folds, goal, flat = (1.0, -1.9, 1.5), np.array([0.19 * side, 0.26 if wolf else 0.34, 0.0]), 0.0
            elif wolf or bear:
                folds, goal, flat = (-0.95, 2.35), np.array([0.05 * side, 0.36, 0.0]), 0.0
            else:
                folds, goal, flat = ((-0.35, 1.75, -2.75) if len(tall) > 2 else (0.9, -2.3)), np.array([0.03 * side, 0.05, 0.02]), -1.9
            for b, a in zip(tall, folds):
                p.bend(b, X, a)
            goal = foot + S * goal
            p.reach(leg, goal, spin(X, flat), stay=0.03, steps=30)
        p.move[2] += breath(t)
        return trim(p, t, 0.05, 0.55 if wolf else 0.2, 0.5)
    loop("rest", 4.0, rest)

    def hurt(t):
        k = math.sin(math.pi * t) ** 0.7 if t < 1 else 0.0
        p = crouch(rig.pose(), 0.07 * S * k, 0.03 * k, -0.05 * S * k)
        p.tilt(Y, 0.07 * k, middle)
        nod(p, -0.10 * k, 0.12 * k, -0.45 * k)
        gape(p, (0.20 if deer else 0.42) * k)
        p.bend(rig.tail, X, 0.3 * k)
        return p.plant(stay=0.01)
    once("hurt", 0.42, hurt)

    # --- muerte: ceden las patas y cae sobre el costado izquierdo ------------------------------------------------
    def fall(t):
        give, roll, slack = ease(0.0, 0.42, t), ease(0.16, 0.66, t), ease(0.5, 0.95, t)
        p = rig.pose()
        crouch(p, 0.30 * S * give, -0.14 * math.sin(math.pi * min(1, t / 0.6)) if t < 0.6 else 0.0)
        nod(p, -0.40 * give + 0.22 * slack, -0.10 * give - 0.05 * slack, 0.12 * slack)
        gape(p, 0.30 * give * (1 - slack) + 0.13 * slack)
        if roll < 1:
            q = p.copy().plant(stay=0.006)
        limp = p.copy()
        # Tirado: las patas quedan estiradas, cada una distinta, y las de arriba cuelgan hacia el suelo.
        for leg, swing, knee, drop in (("fL", 0.30, -0.45, 0.10), ("fR", -0.12, -0.75, 0.34), ("rL", -0.20, 0.30, 0.08), ("rR", 0.22, 0.42, 0.30)):
            chain, foot, _ = rig.legs[leg]
            limp.bend(chain[0], X, swing)
            limp.bend(chain[0], Y, drop)
            limp.bend(chain[1:], X, knee)
            limp.bend(foot, X, -0.5)
        limp.bend(rig.tail, X, -0.1)
        p = mix(q, limp, roll) if roll < 1 else limp
        p.tilt(Y, -math.pi / 2 * 0.985 * roll, np.array([middle[0], 0, 0.25 * S]))
        nod(p, 0, 0, 0)
        return skin.settle(p, 0.012 * S * roll)
    once("death", 1.25, fall)
    return out


def orthogonal(m):
    u, _, v = np.linalg.svd(m)
    return u @ v


def mix(a, b, k):
    out = a.copy()
    out.move = a.move * (1 - k) + b.move * k
    for i in range(len(out.turn)):
        out.turn[i] = orthogonal(a.turn[i] * (1 - k) + b.turn[i] * k)
    return out


def blend(frames, at):
    i = int(at) % (len(frames) - 1)
    return mix(frames[i], frames[i + 1], at - int(at))
