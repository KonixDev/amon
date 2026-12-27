"""MakeHuman (CC0) sin su programa: la malla base, sus deformaciones y lo que se apoya en ella (pelo, ojos, pestañas)."""
import glob
import gzip
import json
import os

import numpy as np


class MakeHuman:
    """`root` = donde se abrieron los originales: `base/` (malla, deformaciones y pesos) y `packs/` (piel, pelo, ojos)."""

    def __init__(self, root):
        self.base, self.packs = os.path.join(root, "base"), os.path.join(root, "packs")
        self.rest, self.uv, faces, groups = read_obj(os.path.join(self.base, "3dobjs/base.obj"))
        self.faces = [f for f, g in zip(faces, groups) if g == "body"]
        self.count = 13380
        spans = json.load(open(os.path.join(self.base, "mesh_metadata/basemesh_vertex_groups.json")))
        self.joints = {k[6:]: v[0] for k, v in spans.items() if k.startswith("joint-")}
        self.weights = json.load(open(os.path.join(self.base, "rigs/standard/weights.default.json")))["weights"]

    def target(self, path):
        rows = [line.split() for line in gzip.open(path, "rt") if line[0].isdigit()]
        return np.array([int(r[0]) for r in rows], int), np.array([[float(x) for x in r[1:4]] for r in rows], float).reshape(-1, 3)

    def shape(self, details=(), **macro):
        """Puntos en metros, parados en z = 0 y mirando a -Y. `details` = {deformacion: cuanto}."""
        v = self.rest.copy()
        folder = os.path.join(self.base, "targets")
        for path, amount in macros(folder, **macro).items():
            i, d = self.target(path)
            v[i] += d * amount
        for name, amount in dict(details).items():
            found = glob.glob(os.path.join(folder, "*", f"{name}.target.gz"))
            if not found:
                raise ValueError(f"MakeHuman no tiene {name}")
            i, d = self.target(found[0])
            v[i] += d * amount
        v = np.stack([v[:, 0], -v[:, 2], v[:, 1]], axis=1) * 0.1
        v[:, 2] -= v[: self.count, 2].min()
        return v

    def joint(self, v, name):
        a, b = self.joints[name]
        return v[a : b + 1].mean(axis=0)

    def dress(self, folder, v):
        """Un accesorio puesto sobre `v`: puntos, uv, caras y, de cada punto, los tres de abajo con su peso."""
        file = glob.glob(os.path.join(self.packs, folder, "*.mhclo"))[0]
        scale, rows, model, reading = np.ones(3), [], "", False
        # Sus ejes: X, arriba, frente. Los de aca: X, -frente, arriba.
        own = np.stack([v[:, 0], v[:, 2], -v[:, 1]], axis=1)
        for line in open(file, errors="ignore"):
            s = line.split()
            if not s or s[0].startswith("#"):
                continue
            if s[0] in ("x_scale", "y_scale", "z_scale"):
                k = "xyz".index(s[0][0])
                scale[k] = abs(own[int(s[1])][k] - own[int(s[2])][k]) / float(s[3])
            elif s[0] == "obj_file":
                model = s[1]
            elif s[0] == "verts":
                reading = True
            elif reading and s[0].isdigit():
                n = [float(x) for x in s]
                rows.append((n[:3], n[3:6], n[6:9]) if len(n) >= 9 else ([n[0]] * 3, [1, 0, 0], [0, 0, 0]))
            elif s[0] == "delete_verts":
                reading = False
        under = np.array([r[0] for r in rows], int)
        share = np.array([r[1] for r in rows], float)
        p = (own[under] * share[:, :, None]).sum(axis=1) + np.array([r[2] for r in rows], float) * scale
        _, uv, faces, _ = read_obj(os.path.join(os.path.dirname(file), model))
        return np.stack([p[:, 0], -p[:, 2], p[:, 1]], axis=1), uv, faces, under, share


def read_obj(path):
    v, uv, faces, groups, group = [], [], [], [], ""
    for line in open(path, errors="ignore"):
        s = line.split()
        if not s:
            continue
        if s[0] == "v":
            v.append([float(x) for x in s[1:4]])
        elif s[0] == "vt":
            uv.append([float(x) for x in s[1:3]])
        elif s[0] == "g":
            group = s[1] if len(s) > 1 else ""
        elif s[0] == "f":
            corners = [c.split("/") for c in s[1:]]
            faces.append(([int(c[0]) - 1 for c in corners], [int(c[1]) - 1 for c in corners]))
            groups.append(group)
    return np.array(v), np.array(uv), faces, groups


def macros(folder, gender, age, muscle, weight, race, cup=0.45, firm=0.7, ideal=0.7):
    """Que deformaciones grandes van y cuanto: las mismas mezclas que hace MakeHuman. `age` 0,5 = 25 años y 1 = 90."""

    def three(x, low, mid, high):
        return {low: 1 - 2 * x, mid: 2 * x} if x < 0.5 else {mid: 2 - 2 * x, high: 2 * x - 1}

    out = {}

    def add(name, amount):
        path = os.path.join(folder, f"{name}.target.gz")
        if amount > 1e-3 and os.path.exists(path):
            out[path] = out.get(path, 0) + amount

    for a, wa in {"young": min(1, 2 - 2 * age), "old": max(0, 2 * age - 1)}.items():
        for r, wr in race.items():
            add(f"macrodetails/{r}-{gender}-{a}", wa * wr)
        for m, wm in three(muscle, "minmuscle", "averagemuscle", "maxmuscle").items():
            for w, ww in three(weight, "minweight", "averageweight", "maxweight").items():
                k, body = wa * wm * ww, f"{gender}-{a}-{m}-{w}"
                add(f"macrodetails/universal-{body}", k)
                add(f"macrodetails/proportions/{body}-idealproportions", k * abs(ideal - 0.5) * 2)
                if gender == "female":
                    for c, wc in three(cup, "mincup", "averagecup", "maxcup").items():
                        for f, wf in three(firm, "minfirmness", "averagefirmness", "maxfirmness").items():
                            add(f"breast/{body}-{c}-{f}", k * wc * wf)
    return out
