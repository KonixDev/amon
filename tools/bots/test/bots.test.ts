import { afterAll, beforeAll, expect, test } from 'bun:test'
import { ActionCode, ActionKind, PlayerFlag, RejectCode, decodeClient, encodeServer } from '@amon/shared/protocol'
import type { ServerMessage } from '@amon/shared/protocol'
import { createWorld, findSpawn, heightAt } from '@amon/shared/worldgen'
import { percentile } from '../src/metrics.ts'
import { ProcessWatch, parseCpuTime, parseGetProcess, parsePs, sampleProcess } from '../src/process.ts'
import type { ProcessSample } from '../src/process.ts'
import { readInfo, runBots } from '../src/run.ts'
import { startServer, tokenOf } from './server.ts'
import type { Place, TestServer } from './server.ts'

const SEED = 7
const SIZE = 2048

let server: TestServer
beforeAll(async () => {
  const world = createWorld({ seed: SEED, size: SIZE })
  /** `ahead` metros tierra adentro de la costa número `n`. */
  const place = (n: number, ahead: number): Place => {
    const { x, z, yaw } = findSpawn(world, n)
    const at = { x: x - Math.sin(yaw) * ahead, z: z - Math.cos(yaw) * ahead }
    return { ...at, y: heightAt(world, at.x, at.z), yaw }
  }
  // Dos costas con árboles a 178 m: el que pelea tarda más en llegar a la segunda que lo que dura el test.
  server = await startServer(SEED, SIZE, [place(49, 0), place(49, 8), place(52, 0), place(52, 4)])
}, 15_000)
afterAll(() => server.stop())

test('cuatro bots juegan contra el servidor real', async () => {
  const report = await runBots({
    url: server.url, modes: ['pelear', 'quieto', 'construir', 'caminar'], tokens: [0, 1, 2, 3].map(tokenOf),
    seconds: 15,
    until: ([, still, builder, walker]) =>
      still.metrics.respawns > 0 && builder.metrics.pieces > 0 && walker.metrics.walked > 20,
  })
  const [fighter, still, builder, walker] = report.bots
  expect(report.total).toMatchObject({ entered: 4, disconnections: 0, unreadable: 0 })
  expect(builder.wood).toBeGreaterThanOrEqual(70)
  expect(builder.pieces).toBeGreaterThan(0)
  expect(fighter.kills).toBeGreaterThan(0)
  expect(fighter.bagsSeen).toBeGreaterThan(0)
  expect(still.deaths).toBeGreaterThan(0)
  expect(still.respawns).toBeGreaterThan(0)
  expect(walker.walkedM).toBeGreaterThan(20)
  expect(walker.corrections).toBe(0)
  expect(walker.latencyMs.median).not.toBeNull()
  expect(walker.upBytesPerSec).toBeGreaterThan(0)
  expect(report.server).toMatchObject({ seed: SEED, size: SIZE })
}, 20_000)

test('cuenta correcciones, rechazos y cortes; las respuestas fuera de orden no molestan', async () => {
  const world = createWorld({ seed: SEED, size: SIZE })
  const { yaw, ...pos } = findSpawn(world, 49)
  let inputs = 0
  const send = (ws: Bun.ServerWebSocket<unknown>, message: ServerMessage): void => { ws.sendBinary(encodeServer(message)) }
  // Un servidor que no lo deja moverse, contesta golpes que nadie dio y después lo echa.
  const fake = Bun.serve({
    port: 0,
    fetch: (request, self) => (self.upgrade(request) ? undefined : new Response('', { status: 404 })),
    websocket: {
      message(ws, data) {
        const message = typeof data === 'string' ? null : decodeClient(data)
        if (message?.type === 'Hello') {
          send(ws, {
            type: 'Welcome', protocol: 1, worldgen: 1, playerId: 1, seed: SEED, size: SIZE, time: 0, dayTime: 0.5,
            dayLengthSec: 60, serverName: 'falso', pos, yaw,
          })
        }
        if (message?.type !== 'Input') return
        send(ws, {
          type: 'Snapshot', time: ++inputs, ackSeq: message.seq, players: [],
          self: { pos, vel: { x: 0, y: 0, z: 0 }, flags: PlayerFlag.Grounded, hp: 100, hunger: 250, thirst: 250 },
        })
        if (inputs === 5) for (const code of [ActionCode.TooFast, ActionCode.Ok]) send(ws, { type: 'ActionResult', action: ActionKind.Swing, code })
        if (inputs === 20) {
          send(ws, { type: 'Reject', code: RejectCode.Kicked, detail: 'chau' })
          ws.close()
        }
      },
    },
  })
  const report = await runBots({
    url: `ws://127.0.0.1:${fake.port}/ws`, modes: ['caminar'], seconds: 5, until: ([bot]) => bot.leftAt !== null,
  })
  await fake.stop(true)
  expect(report.total).toMatchObject({ entered: 1, disconnections: 1, accepted: 1, rejected: { TooFast: 1 } })
  expect(report.bots[0].dropped).toContain('chau')
  expect(report.total.corrections).toBeGreaterThan(5)
  expect(report.total.worstCorrectionM).toBeGreaterThan(0.01)
  expect(report.server).toBeNull()
})

test('sin /info el servidor queda sin dato, no en cero', async () => {
  expect(await readInfo('ws://127.0.0.1:1/ws')).toBeNull()
  const old = Bun.serve({ port: 0, fetch: () => Response.json({ players: 3, step: { avgMs: 1.5 } }) })
  expect(await readInfo(`ws://127.0.0.1:${old.port}/ws`)).toEqual({
    players: 3, seed: null, size: null, avgMs: 1.5, p95Ms: null, maxMs: null, skipped: null,
  })
  await old.stop(true)
})

test('memoria y CPU: lo que no se entiende es null', () => {
  expect(parseCpuTime('0:12.34')).toBeCloseTo(12.34)
  expect(parseCpuTime('1-02:03:04')).toBe(93_784)
  expect(parseCpuTime('nada')).toBeNull()
  expect(parsePs(' 204800   1:01.50\n')).toEqual({ rssMb: 200, cpuSec: 61.5 })
  expect(parsePs('')).toBeNull()
  expect(parseGetProcess('{"WorkingSet64":1048576,"CPU":2.5}')).toEqual({ rssMb: 1, cpuSec: 2.5 })
  expect(parseGetProcess('{"WorkingSet64":1048576,"CPU":null}')).toBeNull()
})

test('sampleProcess devuelve null para un pid inexistente', async () => {
  expect(await sampleProcess(2 ** 30)).toBeNull()
}, 30_000)

test('sampleProcess mide el proceso actual', async () => {
  const sample = await sampleProcess(process.pid)
  expect(sample).not.toBeNull()
  expect(sample!.rssMb).toBeGreaterThan(0)
  expect(sample!.cpuSec).toBeGreaterThanOrEqual(0)
}, 30_000)

test('ProcessWatch encadena muestreos, espera en stop() y calcula memoria y CPU', async () => {
  let inFlight = 0
  let maxInFlight = 0
  let calls = 0
  const order: string[] = []
  let midSampleStarted: (() => void) | null = null
  const inMidSample = new Promise<void>((resolve) => { midSampleStarted = resolve })
  const samples: readonly ProcessSample[] = [
    { rssMb: 100, cpuSec: 1 },
    { rssMb: 250, cpuSec: 1.5 },
    { rssMb: 180, cpuSec: 2 },
    { rssMb: 150, cpuSec: 2.5 },
  ]
  const watch = new ProcessWatch(1, async () => {
    inFlight++
    maxInFlight = Math.max(maxInFlight, inFlight)
    const index = calls++
    order.push(`start:${index}`)
    if (index === 2) midSampleStarted?.()
    await Bun.sleep(index === 3 ? 5 : 30)
    order.push(`end:${index}`)
    inFlight--
    return samples[Math.min(index, samples.length - 1)]
  })
  await watch.start(5)
  await inMidSample
  const report = await watch.stop()
  const callsAfterStop = calls
  await Bun.sleep(40)

  expect(maxInFlight).toBe(1)
  expect(inFlight).toBe(0)
  expect(calls).toBe(callsAfterStop)
  expect(order).toEqual(['start:0', 'end:0', 'start:1', 'end:1', 'start:2', 'end:2', 'start:3', 'end:3'])
  expect(report.rssMb).toBe(150)
  expect(report.maxRssMb).toBe(250)
  expect(report.cpuPercent).not.toBeNull()
  expect(report.cpuPercent!).toBeGreaterThan(0)
})

test('percentiles', () => {
  expect(percentile([], 0.5)).toBeNull()
  expect(percentile([5, 1, 3], 0.5)).toBe(3)
  expect(percentile([1, 2, 3, 4], 0.95)).toBe(4)
})
