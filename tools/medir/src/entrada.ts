/** De «Entrar» a jugable y KB recibidos, contra un servidor real con un mundo sin tocar. Cada entrada es un Chrome nuevo con el perfil vacío. */
import type { WorldSize } from '@amon/shared/config'
import { TestServer, closeAll, marksOf, netOf, openChrome, submitEntry, waitForGame } from '../../e2e/src/lib.ts'

export interface EntryRun {
  /** ms desde el clic en «Entrar». */
  playableMs: number
  worldMs: number
  sectorMs: number
  /** KB por el WebSocket hasta poder jugar, y 3 s después. */
  kb: number
  kbAfter3s: number
}
export interface Spread { median: number; worst: number }
export interface EntryReport { size: WorldSize; entries: EntryRun[]; playableMs: Spread; kb: Spread; kbAfter3s: Spread }

export function spread(values: readonly number[]): Spread {
  const sorted = [...values].sort((a, b) => a - b)
  return { median: sorted[Math.floor(sorted.length / 2)] ?? NaN, worst: sorted.at(-1) ?? NaN }
}

export async function measureEntries(seed: number, size: WorldSize, times: number): Promise<EntryReport> {
  const server = new TestServer(seed, size)
  const entries: EntryRun[] = []
  try {
    await server.start()
    const host = `localhost:${server.port}`
    for (let n = 1; n <= times; n++) {
      const page = await openChrome(`entrada ${n}`, host, n, { width: 1920, height: 1080 })
      await page.goto(`http://${host}/?prueba=1`)
      await page.waitForSelector('button[type=submit]')
      await submitEntry(page, `Medida ${n}`)
      await waitForGame(page, `medida-${n}`, 60_000)
      const kb = (await netOf(page)).received / 1024
      const { enter, world, sector, playable } = await marksOf(page)
      await Bun.sleep(3000)
      const kbAfter3s = (await netOf(page)).received / 1024
      entries.push({ playableMs: (playable ?? NaN) - enter, worldMs: (world ?? NaN) - enter, sectorMs: (sector ?? NaN) - enter, kb, kbAfter3s })
      await closeAll()
    }
  } finally {
    await closeAll()
    await server.dispose()
  }
  const of = (key: keyof EntryRun): Spread => spread(entries.map((e) => e[key]))
  return { size, entries, playableMs: of('playableMs'), kb: of('kb'), kbAfter3s: of('kbAfter3s') }
}
