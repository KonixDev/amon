/** `bun run desktop`: el programa sin empaquetar, en esta máquina. */
import { join } from 'node:path'
import electron from 'electron'
import { hostTarget } from '../../server/build.ts'
import { STAGE, stage } from './stage.ts'

await stage(hostTarget())
const child = Bun.spawn([electron as unknown as string, join(STAGE, 'app'), ...process.argv.slice(2)], { stdio: ['inherit', 'inherit', 'inherit'] })
process.exit(await child.exited)
