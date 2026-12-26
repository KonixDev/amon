/** Un Worker del mundo: su propia instancia de `worker.wasm`, con su memoria. El módulo llega compilado. */
import { Blobs, commonHost, workerHost } from './host.ts'
import type { FromWorker, ToWorker } from './host.ts'
import { Module, importsFor } from './modulo.ts'

const blobs = new Blobs()
let module: Module | null = null
/** Lo que llegó antes de estar listo. */
const waiting: Extract<ToWorker, { type: 'message' }>[] = []

const failed = (detail: string): void => {
  const message: FromWorker = { type: 'failed', detail }
  self.postMessage(message)
}
const deliver = (to: Module, { data, blob }: Extract<ToWorker, { type: 'message' }>): void => {
  to.send('amon_worker_message', data, blob ? blobs.add(blob) : 0)
}

async function start(compiled: WebAssembly.Module): Promise<void> {
  const current = (): Module => {
    if (!module) throw new Error('el módulo todavía no está')
    return module
  }
  const imports = importsFor(compiled, { ...commonHost(current, blobs), ...workerHost(current, blobs) }, (name) => { throw new Error(`${name} no existe en un Worker`) })
  const app = new Module(await WebAssembly.instantiate(compiled, imports), failed)
  module = app
  app.start('amon_worker_init')
  for (const message of waiting.splice(0)) deliver(app, message)
}

self.onmessage = ({ data: message }: MessageEvent<ToWorker>) => {
  if (message.type === 'start') start(message.module).catch((error: unknown) => { failed(error instanceof Error ? error.message : String(error)) })
  else if (module) deliver(module, message)
  else waiting.push(message)
}
