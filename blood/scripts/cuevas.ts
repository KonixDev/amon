/**
 * Mira y mide las cuevas volando: la boca de afuera, la entrada y cada sala, con y sin antorcha.
 *
 *   bun blood/scripts/cuevas.ts <carpeta> [--semilla 7] [--mapa 4096] [--hora 0.42] [--calidad high] [--cliente blood/dist/client] [--cuantas 2]
 *
 * Junto a cada captura dice los cuadros por segundo.
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(`--${name}`)
  return at < 0 ? fallback : args.splice(at, 2)[1] ?? fallback
}
const [seed, size, hour, quality] = [option('semilla', '7'), option('mapa', '4096'), option('hora', '0.42'), option('calidad', 'high')]
const count = Number(option('cuantas', '2'))
process.env['AMON_CLIENT'] = resolve(option('cliente', join(import.meta.dir, '../dist/client')))
const { openFly, withClient } = await import('../../tools/medir/src/correr.ts')
const folder = resolve(args[0] ?? '/tmp/amon-cuevas')
mkdirSync(folder, { recursive: true })

interface Point { x: number; y: number; z: number }
interface Den { kind: number; x: number; z: number; radius: number; ready: boolean; mouths: (Point & { inX: number; inZ: number })[]; rooms: (Point & { radius: number; role: number })[] }
interface Handle { caves(): Den[]; hold(item: number, aiming: number, hands: number, stride: number): void }
const ROLES = ['sala', 'agua', 'campamento', 'fondo', 'salto', 'rincon']
const TORCH = 18

await withClient(async (browser, origin) => {
  const page = await openFly(browser, origin, { semilla: seed, mapa: size, calidad: quality, limpio: '1', hora: hour })
  const dens = (): Promise<Den[]> => page.evaluate(() => (window.__amon as unknown as Handle).caves())
  const hold = (item: number): Promise<void> => page.evaluate((i) => { (window.__amon as unknown as Handle).hold(i, 0, 0, -1) }, item)
  const shoot = async (name: string, x: number, y: number, z: number, yaw: number, pitch: number, wait = 900): Promise<void> => {
    await page.evaluate((v) => { window.__amon.look(v[0]!, v[1]!, v[2]!, v[3]!, v[4]!) }, [x, y, z, yaw, pitch])
    await page.waitForTimeout(250)
    // Con la máquina ocupada puede no terminar nunca: se saca igual, avisando.
    await page.waitForFunction(() => window.__amon.settled(), undefined, { timeout: 15_000 }).catch(async () => { console.log(`  sin terminar: ${JSON.stringify(await page.evaluate(() => window.__amon.stats()))}`) })
    await page.waitForTimeout(wait)
    const s = await page.evaluate(() => window.__amon.stats())
    await page.screenshot({ path: join(folder, `${name}.png`) })
    console.log(`${name} · ${s.fps.toFixed(0)} fps · ${s.calls} dibujos · ${(s.triangles / 1e6).toFixed(2)} M triángulos`)
  }
  const all = await dens()
  if (all.length === 0) throw new Error('este mundo no tiene cuevas')
  console.log(`${all.length} cuevas: ${all.map((d) => `${d.kind}@${d.x},${d.z}`).join(' ')}`)
  const picked = [...all.filter((d) => d.kind === 7).slice(0, count), ...all.filter((d) => d.kind === 6).slice(0, count)]
  for (const den of picked) {
    const number = all.indexOf(den)
    await page.evaluate((v) => { window.__amon.look(v[0]!, 260, v[1]!, 0, -1.2) }, [den.x, den.z])
    await page.waitForFunction((i) => (window.__amon as unknown as Handle).caves()[i]?.ready, number, { timeout: 30_000 })
    const now = (await dens())[number]!
    const tag = `${seed}-${number}-${den.kind === 7 ? 'grande' : 'chica'}`
    for (const [i, m] of now.mouths.entries()) {
      const yaw = Math.atan2(-m.inX, -m.inZ)
      await hold(-1)
      await shoot(`${tag}-boca${i}-lejos`, m.x - m.inX * 22, m.y + 5, m.z - m.inZ * 22, yaw, -0.12, 1800)
      await shoot(`${tag}-boca${i}`, m.x - m.inX * 7, m.y + 1.9, m.z - m.inZ * 7, yaw, -0.08)
      await shoot(`${tag}-boca${i}-adentro`, m.x + m.inX * 6, m.y + 0.4, m.z + m.inZ * 6, yaw + Math.PI, 0.05)
    }
    for (const [i, r] of now.rooms.entries()) {
      // Desde un costado de la sala, mirando al centro.
      const a = i * 1.9
      const [x, z] = [r.x + Math.cos(a) * r.radius * 0.45, r.z + Math.sin(a) * r.radius * 0.45]
      await hold(TORCH)
      await shoot(`${tag}-${i}-${ROLES[r.role]}`, x, r.y + 1.75, z, Math.atan2(x - r.x, z - r.z), -0.05)
      if (i === 1) {
        await hold(-1)
        await shoot(`${tag}-${i}-${ROLES[r.role]}-a-oscuras`, x, r.y + 1.75, z, Math.atan2(x - r.x, z - r.z), -0.05)
      }
    }
  }
})
process.exit(0)
