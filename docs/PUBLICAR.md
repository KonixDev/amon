# Antes de hacer público el repo

El historial de este repo tiene una malla de BlenderKit (licencia Royalty Free, no se puede redistribuir suelta): la pala de la cantera que estuvo en `assets/models/sites/quarry.glb` desde el commit `44059d3` hasta que la reemplazó `4576545`. El blob es `d8b29226cfe96f44391b52b7c12ff00ad4c20ee9`. No está en `main`, que entra con squash.

Borrar ramas **no alcanza**: esos commits quedan también en `refs/pull/31/head`, que GitHub no deja borrar. Por eso no se le cambia la visibilidad a este repo: **se publica desde un repo nuevo que lleve solo la historia de `main`**.

```sh
# 1. Clonar de GitHub solo main, sin las otras ramas ni los refs de los PR.
git clone --single-branch --branch main --no-tags --no-local https://github.com/KonixDev/amon.git amon-publico
cd amon-publico

# 2. Comprobar que el blob no está. Tiene que imprimir 0; si no, no publicar.
git rev-list --objects --all | grep -c d8b29226cfe96f44391b52b7c12ff00ad4c20ee9

# 3. Subir solo main al repo nuevo, creado vacío.
git push <repo-nuevo> main
```

No usar `git push --mirror` ni `--all`, ni un fork: se llevan las ramas o comparten los objetos. Los cambios siguientes se hacen en el repo nuevo.
