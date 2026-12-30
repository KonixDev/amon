/**
 * Verificación de `hosting.wasm` compilado (corre tras `bun blood/scripts/build.ts` en `ci-local.sh` y CI).
 * Falla si falta el `.wasm` en vez de saltearse en silencio.
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  FORMAT_VERSION,
  LEASE_MS,
  MemoryPartyDb,
  PartySaver,
  decodeRowPacket,
  encodeRows,
  roomOfSecret,
} from '../../web/puente/guardado.ts'
import { Blobs, commonHost } from '../../web/puente/host.ts'
import { Module, importsFor } from '../../web/puente/modulo.ts'

const WASM_PATH = join(import.meta.dir, '../../dist/client/hosting.wasm')
if (!existsSync(WASM_PATH)) {
  throw new Error(`falta ${WASM_PATH}: compilá antes con \`bun blood/scripts/build.ts\``)
}

const PROTOCOL_VERSION = 19
const WORLDGEN_VERSION = 4
const CLOSE_MARK = 0xffffffff
const OUT_SENDS = 1
const OUT_ROWS = 2
const OUT_GREETED = 3
const OUT_ERROR = 4
const BUTTON_FORWARD = 1

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function encodeHello(name: string, token: Uint8Array, password = ''): Uint8Array<ArrayBuffer> {
  const nameBytes = encoder.encode(name)
  const passBytes = encoder.encode(password)
  const out = new Uint8Array(1 + 2 + 2 + 2 + nameBytes.length + 32 + 2 + passBytes.length)
  const view = new DataView(out.buffer)
  let at = 0
  out[at++] = 1
  view.setUint16(at, PROTOCOL_VERSION, true); at += 2
  view.setUint16(at, WORLDGEN_VERSION, true); at += 2
  view.setUint16(at, nameBytes.length, true); at += 2
  out.set(nameBytes, at); at += nameBytes.length
  out.set(token, at); at += 32
  view.setUint16(at, passBytes.length, true); at += 2
  out.set(passBytes, at)
  return out
}

function encodeInput(seq: number, buttons: number, yaw: number, pitch: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(1 + 4 + 2 + 4 + 4)
  const view = new DataView(out.buffer)
  out[0] = 2
  view.setUint32(1, seq, true)
  view.setUint16(5, buttons, true)
  view.setFloat32(7, yaw, true)
  view.setFloat32(11, pitch, true)
  return out
}

function encodeChat(text: string): Uint8Array<ArrayBuffer> {
  const bytes = encoder.encode(text)
  const out = new Uint8Array(1 + 2 + bytes.length)
  out[0] = 10
  new DataView(out.buffer).setUint16(1, bytes.length, true)
  out.set(bytes, 3)
  return out
}

function decodeWelcomePos(msg: Uint8Array): { playerId: number; x: number; y: number; z: number; yaw: number } {
  const view = new DataView(msg.buffer, msg.byteOffset, msg.byteLength)
  let at = 1 // 64 = Welcome
  at += 2 // protocol
  at += 2 // worldgen
  const playerId = view.getUint32(at, true); at += 4
  at += 4 // seed
  at += 2 // size
  at += 4 // time
  at += 4 // day_time
  at += 4 // day_length_sec
  const nameLen = view.getUint16(at, true); at += 2 + nameLen
  const x = view.getFloat32(at, true); at += 4
  const y = view.getFloat32(at, true); at += 4
  const z = view.getFloat32(at, true); at += 4
  const yaw = view.getFloat32(at, true)
  return { playerId, x, y, z, yaw }
}

function decodeSnapshotPos(msg: Uint8Array): { ackSeq: number; x: number; y: number; z: number } {
  const view = new DataView(msg.buffer, msg.byteOffset, msg.byteLength)
  const ackSeq = view.getUint32(5, true)
  const x = view.getFloat32(9, true)
  const y = view.getFloat32(13, true)
  const z = view.getFloat32(17, true)
  return { ackSeq, x, y, z }
}

function decodeChatMsg(msg: Uint8Array): string {
  const view = new DataView(msg.buffer, msg.byteOffset, msg.byteLength)
  let at = 1
  const fromLen = view.getUint16(at, true); at += 2 + fromLen
  const textLen = view.getUint16(at, true); at += 2
  return decoder.decode(msg.subarray(at, at + textLen))
}

interface Harness {
  app: Module
  sent: { conn: number; data: Uint8Array }[]
  closed: number[]
  greeted: number[]
  errors: string[]
  traps: string[]
  rowPackets: Uint8Array[]
}

async function openWasm(
  compiled: WebAssembly.Module,
  rules: Uint8Array,
  owner: Uint8Array,
  rows: Uint8Array,
  salt: Uint8Array,
  now: number,
  onRows?: (packet: Uint8Array) => void,
): Promise<Harness> {
  const sent: { conn: number; data: Uint8Array }[] = []
  const closed: number[] = []
  const greeted: number[] = []
  const errors: string[] = []
  const traps: string[] = []
  const rowPackets: Uint8Array[] = []
  let mod: Module | null = null
  const current = (): Module => {
    if (!mod) throw new Error('sin módulo')
    return mod
  }
  const blobs = new Blobs()
  const reply = {
    web_reply: (pointer: number, size: number) => {
      const packet = current().copy(pointer, size)
      if (packet.length === 0) return
      const kind = packet[0]
      if (kind === OUT_SENDS) {
        const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength)
        for (let at = 1; at + 8 <= packet.length;) {
          const conn = view.getUint32(at, true)
          const len = view.getUint32(at + 4, true)
          at += 8
          if (len === CLOSE_MARK) closed.push(conn)
          else {
            sent.push({ conn, data: packet.slice(at, at + len) })
            at += len
          }
        }
      } else if (kind === OUT_ROWS) {
        rowPackets.push(packet)
        onRows?.(packet)
      } else if (kind === OUT_GREETED && packet.length >= 5) {
        greeted.push(new DataView(packet.buffer, packet.byteOffset + 1, 4).getUint32(0, true))
      } else if (kind === OUT_ERROR) {
        errors.push(decoder.decode(packet.subarray(1)))
      }
    },
  }
  const imports = importsFor(compiled, { ...commonHost(current, blobs), ...reply }, (name) => {
    throw new Error(`falta import ${name}`)
  })
  const app = new Module(await WebAssembly.instantiate(compiled, imports), (detail) => { traps.push(detail) })
  mod = app
  app.start('amon_hosting_init', rules, owner, rows, salt, now)
  return { app, sent, closed, greeted, errors, traps, rowPackets }
}

const compiled = new WebAssembly.Module(readFileSync(WASM_PATH))

async function checkRoundtrip(): Promise<void> {
  const db = new MemoryPartyDb()
  const secret = '1122334455667788'.repeat(4)
  const room = roomOfSecret(secret)
  const owner = new Uint8Array(32).fill(0x5a)
  const salt = new Uint8Array(32).fill(0x33)
  const rulesBytes = encoder.encode(JSON.stringify({ name: 'Casa', seed: 7, size: 2048, players: 8, pvp: true }))
  const lease = { id: 'sesion-1', at: 1000 }

  await db.claimAndLoad(room, lease, 1000, LEASE_MS, {
    room, secret, name: 'Casa', seed: 7, size: 2048, pvp: true, worldgen: WORLDGEN_VERSION,
    format: FORMAT_VERSION, created: 1000, played: 1000, lease,
  })
  const saver = new PartySaver(db, room, lease, { now: () => 2000 })

  let now = 1000
  const first = await openWasm(compiled, rulesBytes, owner, new Uint8Array(0), salt, now, (packet) => {
    saver.enqueue(decodeRowPacket(packet))
  })
  assert.deepEqual(first.traps, [])
  assert.deepEqual(first.errors, [])
  assert.notEqual(first.app.handle, 0n)

  // Conectar anfitrión y saludar.
  first.app.send('amon_hosting_event', 0, 1, new Uint8Array(0), now)
  first.app.send('amon_hosting_event', 1, 1, encodeHello('Anfitrion', owner), now)
  for (let i = 0; i < 6; i++) {
    now += 34
    first.app.send('amon_hosting_step', now)
  }

  assert.ok(first.greeted.includes(1), 'anfitrión no saludó')
  const welcome1 = first.sent.find((m) => m.conn === 1 && m.data[0] === 64)
  assert.ok(welcome1, 'faltó Welcome inicial')
  const spawn = decodeWelcomePos(welcome1.data)

  // Moverse hacia adelante durante ~25 pasos y frenar para tener una posición quieta en el último snapshot.
  let seq = 1
  for (; seq <= 25; seq++) {
    now += 34
    first.app.send('amon_hosting_event', 1, 1, encodeInput(seq, BUTTON_FORWARD, spawn.yaw, 0), now)
    first.app.send('amon_hosting_step', now)
  }
  for (let i = 0; i < 6; i++, seq++) {
    now += 34
    first.app.send('amon_hosting_event', 1, 1, encodeInput(seq, 0, spawn.yaw, 0), now)
    first.app.send('amon_hosting_backlog', 1, 0)
    first.app.send('amon_hosting_step', now)
  }

  // El anfitrión es administrador (`Config.admins`).
  first.app.send('amon_hosting_event', 1, 1, encodeChat('/god'), now)
  for (let i = 0; i < 3; i++) {
    now += 34
    first.app.send('amon_hosting_step', now)
  }
  const chats = first.sent.filter((m) => m.conn === 1 && m.data[0] === 80).map((m) => decodeChatMsg(m.data))
  assert.ok(chats.some((t) => t.includes('invencible')), 'faltó confirmación de /god')

  const snapshots = first.sent.filter((m) => m.conn === 1 && m.data[0] === 66)
  assert.ok(snapshots.length > 0, 'sin snapshots')
  const moved = decodeSnapshotPos(snapshots[snapshots.length - 1]!.data)
  assert.ok(Math.hypot(moved.x - spawn.x, moved.z - spawn.z) > 1.0, 'el jugador no avanzó')

  // Guardar en caliente (`amon_hosting_save`) antes de cerrar.
  const rowsBefore = first.rowPackets.length
  first.app.send('amon_hosting_save')
  assert.ok(first.rowPackets.length > rowsBefore, 'amon_hosting_save no emitió filas')
  assert.equal(await saver.flushNow(), true)

  // Parar la partida: avisa, corta y deja lo último para guardar.
  first.app.send('amon_hosting_stop')
  assert.ok(first.closed.includes(1), 'amon_hosting_stop no cerró al anfitrión')
  assert.equal(await saver.flushNow(), true)
  await db.releaseLease(room, lease.id, 3000)

  const savedRows = db.rows.get(room)!
  assert.equal(savedRows.has('world'), true)
  assert.ok([...savedRows.keys()].some((k) => k.startsWith('player/')))

  // Reabrir desde las filas guardadas y comprobar que sigue en el mismo lugar.
  const lease2 = { id: 'sesion-2', at: 4000 }
  const loaded = await db.claimAndLoad(room, lease2, 4000, LEASE_MS)
  let now2 = 5000
  const second = await openWasm(compiled, rulesBytes, owner, encodeRows(loaded.rows), new Uint8Array(32).fill(0x77), now2)
  assert.deepEqual(second.traps, [])
  assert.deepEqual(second.errors, [])
  assert.notEqual(second.app.handle, 0n)

  second.app.send('amon_hosting_event', 0, 1, new Uint8Array(0), now2)
  second.app.send('amon_hosting_event', 1, 1, encodeHello('Anfitrion', owner), now2)
  for (let i = 0; i < 6; i++) {
    now2 += 34
    second.app.send('amon_hosting_step', now2)
  }

  const welcome2 = second.sent.find((m) => m.conn === 1 && m.data[0] === 64)
  assert.ok(welcome2, 'faltó Welcome al reabrir')
  const reopened = decodeWelcomePos(welcome2.data)
  assert.equal(reopened.playerId, spawn.playerId)
  assert.ok(Math.hypot(reopened.x - moved.x, reopened.z - moved.z) < 0.01)
  assert.ok(Math.abs(reopened.y - moved.y) < 0.01)
}

async function checkHostileInputs(): Promise<void> {
  const validRules = encoder.encode(JSON.stringify({ name: 'Casa', seed: 7, size: 2048, players: 8, pvp: true }))
  const empty = new Uint8Array(0)
  const salt = new Uint8Array(32)

  // Reglas inválidas.
  const badRules = await openWasm(compiled, encoder.encode('{"seed":7,"size":999,"players":8}'), empty, empty, salt, 100)
  assert.deepEqual(badRules.traps, [])
  assert.equal(badRules.app.alive, true)
  assert.equal(badRules.app.handle, 0n)
  assert.equal(badRules.errors.length, 1)

  // Clave de anfitrión de largo inválido.
  const badOwner = await openWasm(compiled, validRules, new Uint8Array(5), empty, salt, 100)
  assert.deepEqual(badOwner.traps, [])
  assert.equal(badOwner.app.handle, 0n)
  assert.equal(badOwner.errors.length, 1)

  // Format más nuevo no abre.
  const newerRows = encodeRows(new Map([['world', '{"format":99,"worldgen":4,"seed":7,"size":2048,"nextId":1,"worldMs":0,"dayTime":0.5}']]))
  const newer = await openWasm(compiled, validRules, empty, newerRows, salt, 100)
  assert.deepEqual(newer.traps, [])
  assert.equal(newer.app.handle, 0n)
  assert.ok(newer.errors[0]?.includes('más nueva'))

  // Filas truncadas.
  const truncated = await openWasm(compiled, validRules, empty, new Uint8Array([5, 0, 65]), salt, 100)
  assert.deepEqual(truncated.traps, [])
  assert.equal(truncated.app.handle, 0n)
  assert.equal(truncated.errors.length, 1)

  // `now` no finito y llamadas sobre handle 0.
  const badNow = await openWasm(compiled, validRules, empty, empty, salt, Number.NaN)
  assert.deepEqual(badNow.traps, [])
  assert.equal(badNow.app.handle, 0n)
  badNow.app.send('amon_hosting_step', Number.NaN)
  badNow.app.send('amon_hosting_save')
  badNow.app.send('amon_hosting_stop')
  assert.deepEqual(badNow.traps, [])
}

await checkRoundtrip()
await checkHostileInputs()
console.log('hosting.wasm ok (ida y vuelta + entradas hostiles)')
