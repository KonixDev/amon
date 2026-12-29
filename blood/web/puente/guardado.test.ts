import { expect, test } from 'bun:test'
import {
  DELETE_MARK,
  FORMAT_VERSION,
  LEASE_MS,
  MemoryPartyDb,
  PartySaver,
  PartyStoreError,
  decodeRowPacket,
  deleteParty,
  encodeRows,
  exportParty,
  importParty,
  listParties,
  randomHex,
  roomOfSecret,
  sha256,
  validateImport,
} from './guardado.ts'
import type { PartyRecord } from './guardado.ts'

const hex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')

function makeParty(overrides: Partial<PartyRecord> = {}): PartyRecord {
  const secret = overrides.secret ?? '0123456789abcdef'.repeat(4)
  return {
    room: overrides.room ?? roomOfSecret(secret),
    secret,
    name: 'Partida de prueba',
    seed: 7,
    size: 2048,
    pvp: true,
    worldgen: 4,
    format: FORMAT_VERSION,
    created: 1_000,
    played: 2_000,
    lease: null,
    ...overrides,
  }
}

test('sha256 y roomOfSecret funcionan sin crypto.subtle', () => {
  expect(hex(sha256(new Uint8Array(0)))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  expect(hex(sha256(new TextEncoder().encode('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')

  // Casos fijos compartidos con `blood/signal/rooms.test.ts` y `blood/ui/address_tests.blood`.
  expect(roomOfSecret('00'.repeat(32))).toBe('mzuhvlpymk6xo3ep')
  expect(roomOfSecret('0123456789abcdef'.repeat(4))).toBe('jccp3kx6ur6ct7vh')
  expect(roomOfSecret('ff'.repeat(32))).toBe('v6lbg5qpojrv7pnu')
  expect(roomOfSecret('a5'.repeat(32))).toBe('7sfwiaa4l7oq6l2a')

  const secret = randomHex(32)
  const room = roomOfSecret(secret)
  expect(room).toMatch(/^[a-z2-7]{16}$/)
  expect(roomOfSecret(secret)).toBe(room)
  expect(() => roomOfSecret('corto')).toThrow(PartyStoreError)
})

test('codificación binaria de filas ida y vuelta con bajas y cortes truncados', () => {
  const rows = new Map<string, string>([
    ['world', '{"format":1,"worldgen":4,"seed":7,"size":2048,"nextId":5,"worldMs":10,"dayTime":0.5}'],
    ['player/0123456789abcdef', '{"id":1,"name":"Ana ñandú"}'],
    ['events', ''],
  ])
  const encoded = encodeRows(rows)
  const packet = new Uint8Array(1 + encoded.length + 2 + 7 + 4)
  packet[0] = 2
  packet.set(encoded, 1)
  const delAt = 1 + encoded.length
  const view = new DataView(packet.buffer)
  view.setUint16(delAt, 7, true)
  packet.set(new TextEncoder().encode('piece/9'), delAt + 2)
  view.setUint32(delAt + 9, DELETE_MARK, true)

  const decoded = decodeRowPacket(packet)
  expect(decoded.get('world')).toBe(rows.get('world'))
  expect(decoded.get('player/0123456789abcdef')).toBe(rows.get('player/0123456789abcdef'))
  expect(decoded.get('events')).toBe('')
  expect(decoded.get('piece/9')).toBeNull()

  expect(() => decodeRowPacket(packet.subarray(0, 5))).toThrow(PartyStoreError)
})

test('guardado que falla guarda lo pendiente y lo junta con la próxima tanda', async () => {
  const db = new MemoryPartyDb()
  const party = makeParty()
  let now = 10_000
  const lease = { id: 'tab-a', at: now }
  await db.claimAndLoad(party.room, lease, now, LEASE_MS, party)

  const statuses: { ok: boolean; detail?: string }[] = []
  const saver = new PartySaver(db, party.room, lease, {
    now: () => now,
    onStatus: (ok, detail) => { statuses.push(detail !== undefined ? { ok, detail } : { ok }) },
  })

  // Primera tanda: falla la escritura en la base.
  db.failSave = () => new Error('QuotaExceededError')
  saver.enqueue(new Map<string, string | null>([
    ['world', '{"format":1,"worldgen":4,"seed":7,"size":2048,"nextId":3,"worldMs":100,"dayTime":0.4}'],
    ['player/0123456789abcdef', '{"id":1,"x":10}'],
    ['piece/1', '{"id":1}'],
    ['piece/2', '{"id":2}'],
  ]))
  await Promise.resolve()
  await Promise.resolve()

  expect(statuses).toEqual([{ ok: false, detail: 'QuotaExceededError' }])
  expect(saver.hasPending).toBe(true)
  expect(db.rows.get(party.room)?.size).toBe(0)

  // Segunda tanda: vuelve a andar la base y se juntan los dos deltas (pisando claves repetidas y aplicando bajas).
  db.failSave = null
  now += 30_000
  saver.enqueue(new Map<string, string | null>([
    ['world', '{"format":1,"worldgen":4,"seed":7,"size":2048,"nextId":4,"worldMs":200,"dayTime":0.5}'],
    ['player/0123456789abcdef', '{"id":1,"x":25}'],
    ['piece/2', null],
    ['piece/3', '{"id":3}'],
  ]))
  const flushed = await saver.flushNow()
  expect(flushed).toBe(true)
  expect(saver.hasPending).toBe(false)
  expect(statuses).toEqual([{ ok: false, detail: 'QuotaExceededError' }, { ok: true }])

  const stored = db.rows.get(party.room)!
  expect(stored.get('world')).toContain('"nextId":4')
  expect(stored.get('player/0123456789abcdef')).toBe('{"id":1,"x":25}')
  expect(stored.get('piece/1')).toBe('{"id":1}')
  expect(stored.has('piece/2')).toBe(false)
  expect(stored.get('piece/3')).toBe('{"id":3}')
})

test('si llega un cambio más nuevo mientras falla el anterior, gana el más nuevo', async () => {
  const db = new MemoryPartyDb()
  const party = makeParty()
  const now = 5_000
  const lease = { id: 'tab-a', at: now }
  await db.claimAndLoad(party.room, lease, now, LEASE_MS, party)

  let releaseFailure!: () => void
  const firstPending = new Promise<void>((resolve) => { releaseFailure = resolve })
  const origSave = db.saveBatch.bind(db)
  let first = true
  db.saveBatch = async (room, leaseId, ts, delta, meta) => {
    if (first) {
      first = false
      await firstPending
      throw new Error('disk full')
    }
    return origSave(room, leaseId, ts, delta, meta)
  }

  const saver = new PartySaver(db, party.room, lease, { now: () => now })
  saver.enqueue(new Map([['player/0123456789abcdef', '{"x":1}'], ['piece/1', '{"id":1}']]))
  // Mientras la primera escritura está volando, llega una más nueva para el jugador.
  saver.enqueue(new Map([['player/0123456789abcdef', '{"x":99}']]))
  releaseFailure()
  await new Promise((r) => setTimeout(r, 0))

  // El reintento al cerrar escribe x=99 (no pisa con x=1) y conserva piece/1.
  expect(await saver.flushNow()).toBe(true)
  expect(db.rows.get(party.room)?.get('player/0123456789abcdef')).toBe('{"x":99}')
  expect(db.rows.get(party.room)?.get('piece/1')).toBe('{"id":1}')
})

test('lease ajeno impide abrir, borrar, importar y escribir en la misma transacción', async () => {
  const db = new MemoryPartyDb()
  const party = makeParty()
  let now = 100_000
  const tabA = { id: 'tab-a', at: now }
  const tabB = { id: 'tab-b', at: now }

  await db.claimAndLoad(party.room, tabA, now, LEASE_MS, party)

  // A los 10 s (< 15 s), otra pestaña no puede abrir, borrar ni importar encima.
  now += 10_000
  await expect(db.claimAndLoad(party.room, tabB, now, LEASE_MS)).rejects.toMatchObject({ code: 'leased' })
  await expect(deleteParty(db, party.room, now)).rejects.toMatchObject({ code: 'leased' })
  const exported = await exportParty(db, party.room)
  await expect(importParty(db, exported, now)).rejects.toMatchObject({ code: 'leased' })

  // Renovar cada 5 s extiende el lease: 10 s después sigue viva para tab-a.
  expect(await db.renewLease(party.room, tabA, now)).toBe(true)
  now += 10_000
  await expect(db.claimAndLoad(party.room, tabB, now, LEASE_MS)).rejects.toMatchObject({ code: 'leased' })

  // Pasados 15 s sin renovar, tab-b puede tomar la partida.
  now += LEASE_MS
  await db.claimAndLoad(party.room, { id: tabB.id, at: now }, now, LEASE_MS)

  // Ahora tab-a intenta guardar y renovar: pierde el lease y no pisa nada de tab-b.
  let lost = false
  const saverA = new PartySaver(db, party.room, tabA, {
    now: () => now,
    onLeaseLost: () => { lost = true },
  })
  saverA.enqueue(new Map([['piece/99', '{"id":99}']]))
  expect(await saverA.flushNow()).toBe(false)
  expect(lost).toBe(true)
  expect(saverA.isLeaseLost).toBe(true)
  expect(db.rows.get(party.room)?.has('piece/99')).toBe(false)
  expect(await db.renewLease(party.room, tabA, now)).toBe(false)
})

test('format más nuevo no se abre ni se toca', async () => {
  const db = new MemoryPartyDb()
  const future = makeParty({ format: FORMAT_VERSION + 1 })
  db.parties.set(future.room, future)
  db.rows.set(future.room, new Map([['world', '{"format":2,"nextId":1,"worldMs":0,"dayTime":0.5}']]))

  await expect(db.claimAndLoad(future.room, { id: 'tab-a', at: 1 }, 1, LEASE_MS)).rejects.toMatchObject({ code: 'newer_format' })
  expect(db.parties.get(future.room)?.lease).toBeNull()
  await expect(exportParty(db, future.room)).rejects.toMatchObject({ code: 'newer_format' })
})

test('exportar, importar, listar y borrar validando todo antes de escribir', async () => {
  const db1 = new MemoryPartyDb()
  const p1 = makeParty({ name: 'Vieja', played: 1_000 })
  const p2 = makeParty({ secret: 'fedcba9876543210'.repeat(4), name: 'Nueva', played: 5_000, pvp: false, size: 4096 })

  await db1.claimAndLoad(p1.room, { id: 'l1', at: 1_000 }, 1_000, LEASE_MS, p1)
  await db1.saveBatch(p1.room, 'l1', 1_000, new Map<string, string | null>([
    ['world', '{"format":1,"worldgen":4,"seed":7,"size":2048,"nextId":12,"worldMs":500,"dayTime":0.4}'],
    ['player/0123456789abcdef', '{"id":1,"name":"Ana"}'],
    ['piece/10', '{"id":10,"piece":1}'],
    ['ban/deadbeef01234567', '{"identity":"deadbeef01234567","name":"Malo"}'],
    ['trade', '[0,100]'],
    ['events', '{"active_ms":2}'],
  ]))
  await db1.releaseLease(p1.room, 'l1', 1_000)

  await db1.claimAndLoad(p2.room, { id: 'l2', at: 5_000 }, 5_000, LEASE_MS, p2)
  await db1.releaseLease(p2.room, 'l2', 5_000)

  const listed = await listParties(db1)
  expect(listed.map((p) => p.name)).toEqual(['Nueva', 'Vieja'])

  // Exportar e importar en otra base limpia.
  const json = await exportParty(db1, p1.room)
  const db2 = new MemoryPartyDb()
  const imported = await importParty(db2, json, 9_000)
  expect(imported.room).toBe(p1.room)
  expect(imported.lease).toBeNull()
  expect(db2.rows.get(p1.room)?.get('piece/10')).toBe('{"id":10,"piece":1}')
  expect(db2.rows.get(p1.room)?.get('ban/deadbeef01234567')).toContain('deadbeef01234567')

  // Borrar saca la sala y todas sus filas, sin tocar la otra.
  await deleteParty(db1, p1.room, 10_000)
  expect(db1.parties.has(p1.room)).toBe(false)
  expect(db1.rows.has(p1.room)).toBe(false)
  expect(db1.parties.has(p2.room)).toBe(true)

  // Importación inválida: rechaza antes de tocar la base.
  const baseObj = JSON.parse(json) as Record<string, unknown>
  const mutate = (fn: (copy: Record<string, unknown>) => void): string => {
    const copy = structuredClone(baseObj)
    fn(copy)
    return JSON.stringify(copy)
  }

  const badFiles: [string, string][] = [
    ['no es json', 'invalid_import'],
    [mutate((o) => { o['amon'] = 2 }), 'invalid_import'],
    [mutate((o) => { o['format'] = FORMAT_VERSION + 1 }), 'newer_format'],
    [mutate((o) => { (o['party'] as Record<string, unknown>)['room'] = 'aaaaaaaaaaaaaaaa' }), 'invalid_import'],
    [mutate((o) => { (o['party'] as Record<string, unknown>)['size'] = 1024 }), 'invalid_import'],
    [mutate((o) => { (o['party'] as Record<string, unknown>)['name'] = '   ' }), 'invalid_import'],
    [mutate((o) => { (o['rows'] as Record<string, unknown>)['evil/1'] = '{}' }), 'invalid_import'],
    [mutate((o) => { (o['rows'] as Record<string, unknown>)['piece/99'] = 'roto' }), 'invalid_import'],
    [mutate((o) => { (o['rows'] as Record<string, unknown>)['world'] = '{"format":1,"seed":999,"size":2048,"nextId":1,"worldMs":0,"dayTime":0.5}' }), 'invalid_import'],
    [mutate((o) => { (o['rows'] as Record<string, unknown>)['world'] = '{"format":2,"seed":7,"size":2048,"nextId":1,"worldMs":0,"dayTime":0.5}' }), 'newer_format'],
  ]

  const beforeSnapshot = new Map(db2.rows.get(p1.room))
  for (const [bad, code] of badFiles) {
    expect(() => validateImport(bad)).toThrow(PartyStoreError)
    await expect(importParty(db2, bad, 9_000)).rejects.toMatchObject({ code })
  }
  expect(db2.rows.get(p1.room)).toEqual(beforeSnapshot)
})
