/** Presenta a los jugadores: pasa señas entre quien arma una sala y quien entra. Prueba C-1413. */
export interface Line { send(text: string): void; close(): void }
interface Room { host: Line | null; guests: Map<number, Line>; last: number }

export class Rooms {
  private readonly rooms = new Map<string, Room>()
  heard(name: string, line: Line, role: { id: number } , text: string): void {
    const message = JSON.parse(text) as { t: string; id?: number; data?: unknown }
    let room = this.rooms.get(name)
    if (message.t === 'host') {
      room ??= { host: null, guests: new Map(), last: 0 }
      room.host = line
      this.rooms.set(name, room)
      line.send(JSON.stringify({ t: 'ready' }))
    } else if (message.t === 'join') {
      if (!room?.host) { line.send(JSON.stringify({ t: 'error', code: 'no-room' })); line.close(); return }
      role.id = ++room.last
      room.guests.set(role.id, line)
    } else if (message.t === 'data' && role.id > 0) room?.host?.send(JSON.stringify({ t: 'from', id: role.id, data: message.data }))
    else if (message.t === 'to' && room?.host === line) room.guests.get(message.id ?? 0)?.send(JSON.stringify({ t: 'data', data: message.data }))
  }
  left(name: string, line: Line, role: { id: number }): void {
    const room = this.rooms.get(name)
    if (!room) return
    if (room.host === line) this.rooms.delete(name)
    else room.guests.delete(role.id)
  }
}
