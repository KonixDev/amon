# AMON para Windows

| Comando | Qué hace |
|---|---|
| `bun run dist:win` | deja en `dist/` el instalador (`AMON-Instalador-<versión>.exe`), el servidor suelto (`amon-server/`) y el mismo servidor en un `.zip`. Anda desde Windows, Mac o Linux; la primera vez baja Electron y NSIS. No publica nada |
| `bun run desktop` | abre el programa sin empaquetar en esta máquina |
| `bun run desktop:prueba` | abre el programa y prueba «Crear partida», «Conectar por IP», puerto ocupado, cierre y encierro de la página; menos de un minuto, con capturas en `desktop/dist/prueba/`. Con `--empaquetado` lo arma antes igual que el instalador. Mac y Linux |

## Cómo está armado
- `src/main.ts` es lo único que toca Electron. La página sale de `resources/client` por `amon://app/`, con la CSP de `src/page.ts`: puede hablar con el servidor que elija la persona, pero no cargar código ni páginas de ahí.
- El puente (`window.amonDesktop`, tipos en `client/src/net/desktop.ts`) tiene tres llamadas: `status`, `host` y `stop`. `src/bridge.ts` valida lo que llega.
- `src/host.ts` levanta `resources/server/amon-server.exe` con `AMON_CHILD=1`: se le pide guardar y cerrar escribiéndole `stop`, y si el programa muere de golpe se le corta la entrada y hace lo mismo solo.
- La partida queda en `%APPDATA%\AMON\partida` (`server.json`, `world.sqlite`, copias y `server.log`). Actualizar o desinstalar no la borra.
- `amon-server.exe` suelto guarda en `data\`, al lado del `.exe`: hay que ponerlo en una carpeta donde se pueda escribir, no en «Archivos de programa».

## Lo que no tiene
- Firma digital: Windows muestra «Windows protegió su PC» la primera vez → *Más información* → *Ejecutar de todas formas*.
- Ícono y datos propios en `amon-server.exe`: compilando desde Mac, Bun ignora esas opciones sin avisar, así que en sus propiedades y en el aviso del firewall figura como «Bun», de «Oven». El juego y el instalador sí tienen los suyos.
- Actualización automática.

## Qué falta probar en Windows
En una PC con Windows 10 u 11 x64, con `dist/` armado ahí mismo o copiado desde otra máquina:

1. **Armar:** `bun install --frozen-lockfile` y `bun run dist:win`. Termina con «Listo» y los tamaños.
2. **Instalar:** doble clic en `AMON-Instalador-<versión>.exe`. El asistente está en español, deja elegir la carpeta y crea los accesos del escritorio y del menú Inicio, con el faro de ícono.
3. **Crear partida:** abrir AMON → *Crear partida* → nombre → *Crear y entrar*. No aparece ninguna consola. Windows pregunta por el firewall para `amon-server.exe` (puede llamarlo «Bun»): permitir en redes privadas. Se entra al mundo en segundos.
4. **Jugar:** clic para tomar el mouse; F11 pone y saca pantalla completa; agachado (Ctrl) y W no cierra la ventana. En una notebook con dos placas, el Administrador de tareas muestra la GPU de alto rendimiento.
5. **Red:** Esc muestra la dirección para pasar. Desde otra PC de la red: *Conectar por IP* con esa dirección, y también el navegador en `http://<IP>:28900/`.
6. **Cerrar:** *Guardar y cerrar la partida* vuelve a la entrada; la X cierra todo. En el Administrador de tareas no queda `AMON.exe` ni `amon-server.exe`. Volver a abrir → *Seguir la partida* → mismo lugar y mismo inventario. Repetir terminando `AMON.exe` desde el Administrador de tareas: `amon-server.exe` se cierra solo.
7. **Puerto ocupado:** con `amon-server.exe` suelto prendido, *Crear partida* en 28900 avisa que el puerto está ocupado; con otro puerto entra.
8. **Servidor suelto:** descomprimir el `.zip` y doble clic en `amon-server.exe`. La consola muestra nombre, puerto e IP; escribir `stop` guarda y cierra, y cerrar la ventana también. Abrirlo dos veces: la segunda explica que el puerto está ocupado y espera Enter.
9. **Desinstalar:** desde *Aplicaciones instaladas*. Se van la carpeta y los accesos; `%APPDATA%\AMON\partida` queda.
