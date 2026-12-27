"""Esqueleto de los animales: todos los huesos con los ejes del mundo, patas que se apoyan (IK) y los clips por codigo.

Mirando hacia +Y, con X a la derecha y Z arriba. Un giro positivo alrededor de X levanta la cabeza."""
import math

import numpy as np

X, Y, Z = np.eye(3)


def spin(axis, angle):
    c, s = math.cos(angle), math.sin(angle)
    x, y, z = axis
    k = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + s * k + (1 - c) * (k @ k)


def ease(a, b, t):
    t = min(max((t - a) / (b - a), 0.0), 1.0)
    return t * t * (3 - 2 * t)


def wave(t, phase=0.0):
    return math.sin(2 * math.pi * (t + phase))


class Rig:
    def __init__(self, names, parents, heads):
        self.names, self.parents, self.rest = list(names), list(parents), np.array(heads, float)
        self.at = {n: i for i, n in enumerate(self.names)}
        self.offset = np.array([self.rest[i] - (self.rest[p] if p >= 0 else 0) for i, p in enumerate(self.parents)])
        self.size = self.rest[self.at["chest"]][2] if "chest" in self.at else 1.0
        self.legs = {}
        for side in "LR":
            for part in ("front", "rear"):
                chain, b = [], self.at[f"{part}Toe.{side}"]
                while part in self.names[b] or "clavicle" in self.names[b]:
                    chain.insert(0, b)
                    b = self.parents[b]
                # El que toca el suelo: el primer hueso de abajo. De ahi para arriba, lo que dobla.
                low = next(k for k, b in enumerate(chain) if self.rest[b][2] < 0.16 * self.size + 0.02)
                self.legs[part[0] + side] = (chain[:low], chain[low], chain[low + 1:])
        self.neck = self.path("head", "chest")
        self.tail = [i for i, n in enumerate(self.names) if n.startswith("tail")]
        self.ears = {s: [i for i, n in enumerate(self.names) if n.startswith(f"ear.{s}")] for s in "LR"}

    def path(self, low, top):
        out, b = [], self.parents[self.at[low]]
        while b != self.at[top]:
            out.insert(0, b)
            b = self.parents[b]
        return out

    def pose(self):
        return Pose(self)


class Pose:
    """`turn[b]` = giro de cada hueso respecto de su padre, en los ejes del mundo en reposo. `move` = cuanto se corre todo."""

    def __init__(self, rig):
        self.rig = rig
        self.turn = np.tile(np.eye(3), (len(rig.names), 1, 1))
        self.move = np.zeros(3)

    def copy(self):
        p = Pose(self.rig)
        p.turn, p.move = self.turn.copy(), self.move.copy()
        return p

    def solve(self, only=None):
        r = self.rig
        world, at = np.empty_like(self.turn), np.empty_like(r.rest)
        for i, p in enumerate(r.parents):
            if p < 0:
                world[i], at[i] = self.turn[i], r.rest[i] + self.move
            else:
                world[i], at[i] = world[p] @ self.turn[i], at[p] + world[p] @ r.offset[i]
        return world, at

    def bend(self, bones, axis, angle):
        """Reparte `angle` entre los huesos (o uno solo), alrededor de un eje del cuerpo en reposo."""
        bones = [bones] if isinstance(bones, (int, np.integer)) else bones
        if not bones:
            return self
        step = spin(axis, angle / len(bones))
        for b in bones:
            self.turn[b] = self.turn[b] @ step
        return self

    def tilt(self, axis, angle, pivot):
        """Gira todo el cuerpo alrededor de un punto."""
        turn = spin(axis, angle)
        root = self.rig.rest[0] + self.move
        self.move += turn @ (root - pivot) + pivot - root
        self.turn[0] = turn @ self.turn[0]
        return self

    def reach(self, leg, target, flat=None, stay=0.02, hinge=X, steps=14):
        """Lleva una pata a `target` doblando lo menos posible; `flat` = giro del pie en el mundo."""
        r = self.rig
        chain, foot, _ = r.legs[leg]
        first = self.turn.copy()
        dofs = [(b, hinge) for b in chain] + [(chain[0], Y), (chain[-1] if len(chain) < 3 else chain[1], Y)]
        limit = np.zeros(len(dofs))
        cost = np.array([stay] * len(chain) + [stay * 2, stay * 6]) * r.size

        def put(v):
            self.turn[:] = first
            for (b, axis), a in zip(dofs, v):
                self.turn[b] = self.turn[b] @ spin(axis, a)

        up = r.parents[chain[0]]
        world, at = self.solve()
        w0, p0 = world[up], at[up]

        def tip():
            w, p = w0, p0
            for b in chain:
                p = p + w @ r.offset[b]
                w = w @ self.turn[b]
            return p + w @ r.offset[foot]

        v = limit.copy()
        for _ in range(steps):
            put(v)
            here = tip()
            miss = np.concatenate([target - here, -cost * v])
            jac = np.empty((3 + len(v), len(v)))
            jac[3:] = np.diag(cost)
            for k in range(len(v)):
                u = v.copy()
                u[k] += 1e-4
                put(u)
                jac[:3, k] = (tip() - here) / 1e-4
            step = np.linalg.solve(jac.T @ jac + 1e-5 * np.eye(len(v)), jac.T @ miss)
            v = v + np.clip(step, -0.5, 0.5)
            if np.abs(step).max() < 1e-4:
                break
        put(v)
        world, _ = self.solve()
        last = chain[-1]
        self.turn[foot] = world[last].T @ (np.eye(3) if flat is None else flat)
        return self

    def plant(self, legs="fL fR rL rR", lift=None, flat=None, **how):
        """Las patas donde estaban en reposo (mas `lift`, por pata)."""
        for leg in legs.split():
            foot = self.rig.legs[leg][1]
            d = (lift or {}).get(leg, (0, 0, 0))
            self.reach(leg, self.rig.rest[foot] + np.array(d, float), (flat or {}).get(leg), **how)
        return self


class Skin:
    """Deforma los vertices como lo va a hacer el juego: para apoyar el cuerpo en el suelo y no hundirlo."""

    def __init__(self, rig, points, index, weight):
        self.rig, self.points, self.index, self.weight = rig, points, index, weight

    def __call__(self, pose):
        world, at = pose.solve()
        out = np.zeros_like(self.points)
        for k in range(self.index.shape[1]):
            b = self.index[:, k]
            out += self.weight[:, k:k + 1] * (np.einsum("nij,nj->ni", world[b], self.points - self.rig.rest[b]) + at[b])
        return out

    def settle(self, pose, slack=0.0):
        """Sube o baja todo para que lo mas bajo toque el suelo."""
        low = np.sort(self(pose)[:, 2])
        pose.move[2] -= low[max(3, len(low) // 400)] + slack
        return pose
