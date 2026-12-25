/** `/?volar=1&semilla=…&mapa=4096|8192[&correr=metros]`: mirar y medir el mundo sin servidor. */
import { DEFAULT_WORLD_SIZE, WORLD_SIZES } from '@amon/shared/config'
import { heightAt } from '@amon/shared/worldgen'
import type { World } from '@amon/shared/worldgen'
import { TEXTOS } from '../../textos.ts'
import type { GameRenderer, Quality, RenderStats } from '../api.ts'
import { WorldRenderer } from './renderer.ts'

const EYES = 1.65
const RUN_SPEED = 5.8

/** Resultado de `correr`: lo lee la herramienta de medición. */
export interface RunReport {
  done: boolean
  metres: number
  seconds: number
  frames: number
  fps: number
  worstMs: number
  over50: number
  p99Ms: number
  groundNull: number
  uploadMaxMs: number
  frameMaxMs: number
  heading: number
}
export interface FlyHandle {
  renderer: GameRenderer
  stats(): RenderStats
  marks: RenderStats['marks']
  player(): { x: number; y: number; z: number; yaw: number; pitch: number; ground: number | null }
  run(): RunReport | null
  look(x: number, y: number, z: number, yaw: number, pitch: number): void
  time(day: number): void
  settled(): boolean
  world(): World | null
}

const number = (query: URLSearchParams, name: string, fallback: number): number => {
  const value = Number(query.get(name) ?? fallback)
  return query.get(name) !== '' && Number.isFinite(value) ? value : fallback
}

/** Rumbo con más tierra debajo para correr `metres` desde un punto. */
function pickRun(world: World, starts: readonly { x: number; z: number }[], metres: number): { x: number; z: number; yaw: number } {
  const limit = world.params.size / 2 - 20
  let best = { x: starts[0]!.x, z: starts[0]!.z, yaw: 0 }
  let most = -1
  for (const s of starts) {
    for (let k = 0; k < 24; k++) {
      const yaw = (k / 24) * Math.PI * 2
      let land = 0
      for (let d = 0; d <= metres; d += 40) {
        const x = s.x - Math.sin(yaw) * d
        const z = s.z - Math.cos(yaw) * d
        if (Math.abs(x) > limit || Math.abs(z) > limit) { land = -1; break }
        if (heightAt(world, x, z) > 0.3) land++
      }
      if (land > most) {
        most = land
        best = { x: s.x, z: s.z, yaw }
      }
    }
  }
  return best
}

export async function startFly(query: URLSearchParams): Promise<void> {
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;max-width:none;aspect-ratio:auto;border-radius:0;display:block'
  const label = document.createElement('div')
  label.style.cssText = 'position:fixed;left:14px;top:12px;white-space:pre;text-shadow:0 1px 3px #000c;font-size:13px;pointer-events:none'
  document.body.replaceChildren(canvas, label)

  const size = WORLD_SIZES.find((s) => s === number(query, 'mapa', DEFAULT_WORLD_SIZE)) ?? DEFAULT_WORLD_SIZE
  const seed = number(query, 'semilla', 7) >>> 0
  const asked = query.get('calidad')
  const quality: Quality = asked === 'low' || asked === 'high' ? asked : 'medium'
  const fov = number(query, 'fov', 75)
  let day = number(query, 'hora', 0.42)
  const clean = query.has('limpio')

  const renderer = new WorldRenderer()
  renderer.setDayTime(day)
  let runState: RunReport | null = null
  const position = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }
  const handle: FlyHandle = {
    renderer,
    stats: () => renderer.stats(),
    get marks() { return renderer.stats().marks },
    player: () => ({ ...position, ground: renderer.ground(position.x, position.z) }),
    run: () => runState,
    look: (x, y, z, yaw, pitch) => { Object.assign(position, { x, y, z, yaw, pitch }) },
    time: (t) => { day = t; renderer.setDayTime(t) },
    settled: () => {
      const s = renderer.stats()
      return s.tilesPending === 0 && s.sectorsPending === 0 && s.uploadsQueued === 0
    },
    world: () => renderer.world,
  }
  Object.assign(window, { __amon: handle })

  try {
    await renderer.init(canvas, { seed, size }, quality, (step) => { label.textContent = TEXTOS.fly.loading[step] })
  } catch (error) {
    label.textContent = TEXTOS.fly.failed
    throw error
  }
  window.addEventListener('resize', () => { renderer.resize() })

  const spawn = renderer.spawns[0]!
  Object.assign(position, { x: spawn.x, y: spawn.y + EYES, z: spawn.z, yaw: spawn.yaw })
  const metres = query.has('correr') ? Math.max(number(query, 'correr', 2000), 1) || 2000 : 0
  const times: number[] = []
  let warm = 0
  if (metres > 0) {
    const start = pickRun(renderer.world!, renderer.spawns, metres)
    Object.assign(position, { x: start.x, z: start.z, yaw: start.yaw, pitch: 0 })
    runState = {
      done: false, metres: 0, seconds: 0, frames: 0, fps: 0, worstMs: 0, over50: 0, p99Ms: 0, groundNull: 0,
      uploadMaxMs: 0, frameMaxMs: 0, heading: start.yaw,
    }
  }

  const keys = new Set<string>()
  window.addEventListener('keydown', (e) => {
    keys.add(e.code)
    if (e.key === '[' || e.key === ']') handle.time((day + (e.key === ']' ? 0.01 : 0.99)) % 1)
  })
  window.addEventListener('keyup', (e) => { keys.delete(e.code) })
  window.addEventListener('blur', () => { keys.clear() })
  canvas.addEventListener('click', () => { if (metres === 0) void canvas.requestPointerLock() })
  window.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement !== canvas) return
    position.yaw -= e.movementX * 0.0022
    position.pitch = Math.min(Math.max(position.pitch - e.movementY * 0.0022, -1.55), 1.55)
  })

  let last = performance.now()
  let labelAt = 0
  const tick = (now: number): void => {
    const ms = now - last
    last = now
    const dt = Math.min(Math.max(ms / 1000, 0), 0.25)
    if (runState && !runState.done) {
      // Arranca cuando lo que rodea a la largada ya está: el salto hasta ahí no es parte de la carrera.
      if (warm < 90) {
        warm = handle.settled() ? warm + 1 : 0
        position.y = Math.max(renderer.ground(position.x, position.z) ?? position.y - EYES, 0) + EYES
        if (warm === 90) renderer.resetPeaks()
      } else {
        times.push(ms)
        runState.frames++
        runState.seconds += ms / 1000
        if (ms > 50) runState.over50++
        runState.worstMs = Math.max(runState.worstMs, ms)
        const s = renderer.stats()
        runState.frameMaxMs = Math.max(runState.frameMaxMs, s.frameMs)
        runState.uploadMaxMs = s.uploadMaxMs
        const step = Math.min(RUN_SPEED * dt, metres - runState.metres)
        const x = position.x - Math.sin(position.yaw) * step
        const z = position.z - Math.cos(position.yaw) * step
        const ground = renderer.ground(x, z)
        if (ground === null) runState.groundNull++
        else {
          position.x = x
          position.z = z
          position.y = Math.max(ground, -0.6) + EYES
          runState.metres += step
        }
        if (runState.metres >= metres - 0.01) {
          runState.done = true
          runState.fps = runState.frames / runState.seconds
          times.sort((a, b) => a - b)
          runState.p99Ms = times[Math.floor(times.length * 0.99)] ?? 0
        }
      }
    } else {
      const speed = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 90 : 14) * dt
      const forward = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0)
      const side = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0)
      const lift = (keys.has('Space') ? 1 : 0) - (keys.has('KeyC') ? 1 : 0)
      const flat = Math.cos(position.pitch) * forward
      position.x += (-Math.sin(position.yaw) * flat + Math.cos(position.yaw) * side) * speed
      position.z += (-Math.cos(position.yaw) * flat - Math.sin(position.yaw) * side) * speed
      position.y += (Math.sin(position.pitch) * forward + lift) * speed
      const floor = renderer.ground(position.x, position.z)
      if (floor !== null && forward + side + lift !== 0) position.y = Math.max(position.y, floor + 0.4)
    }
    renderer.setCamera(position.x, position.y, position.z, position.yaw, position.pitch, fov)
    renderer.frame(dt)
    if (!clean && now - labelAt > 250) {
      labelAt = now
      const help = metres === 0 ? `\n${TEXTOS.fly.help}` : ''
      label.textContent = TEXTOS.fly.hud(renderer.stats(), position, day) + help
    } else if (clean) label.textContent = ''
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}
