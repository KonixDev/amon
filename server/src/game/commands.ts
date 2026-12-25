/** Órdenes de administrador: por el chat (`/kick …`) y por la consola del servidor. */
import { addItem } from '@amon/shared/game'
import { ItemId } from '@amon/shared/protocol'
import { TEXTS } from '../texts.ts'
import type { Player } from './entities.ts'
import type { GameServer } from './server.ts'

/** Nombre entero, `#número` o número. */
function findPlayer(game: GameServer, who: string): Player | null {
  const wanted = who.toLowerCase()
  for (const player of game.core.players.values()) if (player.name.toLowerCase() === wanted) return player
  return game.core.players.get(Number(who.replace(/^#/, ''))) ?? null
}

function findItem(text: string): { name: string; id: ItemId } | null {
  const wanted = text.toLowerCase()
  for (const [name, id] of Object.entries(ItemId)) {
    if (id !== ItemId.None && (name.toLowerCase() === wanted || String(id) === wanted)) return { name, id }
  }
  return null
}

function clock(dayTime: number): string {
  const minutes = Math.floor(dayTime * 1440)
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

/** Separa por espacios; un nombre con espacios va entre comillas. */
function words(line: string): string[] {
  return [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2])
}

/** Ejecuta una orden ya autorizada y devuelve la respuesta. */
export function runCommand(game: GameServer, line: string): string {
  const [name = '', ...args] = words(line.trim().replace(/^\//, ''))
  const { core } = game
  switch (name.toLowerCase()) {
    case 'players': {
      const list = [...core.players.values()].map((p) => `#${p.id} ${p.name}`)
      return list.length > 0 ? list.join(', ') : TEXTS.nobody
    }
    case 'say': {
      const text = line.trim().replace(/^\/?say\s*/i, '')
      if (text === '') return TEXTS.usage('say <mensaje>')
      core.say(text)
      return text
    }
    case 'save':
      return game.save() ? TEXTS.saved : TEXTS.saveFailed
    case 'time': {
      const match = /^(\d{1,2})(?::(\d{2}))?$/.exec(args[0] ?? '')
      const hour = Number(match?.[1]) + Number(match?.[2] ?? 0) / 60
      if (!(hour >= 0 && hour < 24)) return TEXTS.usage('time <hora de 0 a 23, o 18:30>')
      game.setDayTime(hour / 24)
      return TEXTS.timeSet(clock(hour / 24))
    }
    case 'kick':
    case 'ban': {
      const verb = name.toLowerCase()
      if (args.length === 0) return TEXTS.usage(`${verb} <jugador> [motivo]`)
      const player = findPlayer(game, args[0])
      if (!player) return TEXTS.noPlayer(args[0])
      const reason = args.slice(1).join(' ')
      if (verb === 'ban') game.ban(player, reason)
      else game.kick(player, reason)
      return verb === 'ban' ? TEXTS.bannedBy(player.name) : TEXTS.kickedBy(player.name)
    }
    case 'give': {
      const count = Number(args[2] ?? 1)
      const item = findItem(args[1] ?? '')
      if (!item || !Number.isInteger(count) || count < 1 || count > 30_000) {
        return TEXTS.usage(`give <jugador> <objeto> [cantidad] (objetos: ${Object.keys(ItemId).slice(1).join(' ')})`)
      }
      const player = findPlayer(game, args[0])
      if (!player) return TEXTS.noPlayer(args[0])
      const { inventory, added } = addItem(player.inventory, item.id, count)
      core.setInventory(player, inventory)
      return TEXTS.gave(player.name, added, item.name)
    }
    default: return TEXTS.unknownCommand
  }
}
