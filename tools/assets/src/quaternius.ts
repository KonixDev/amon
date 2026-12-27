import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { CACHE_DIR, ensureDir } from './paths.ts'
import { download } from './polyhaven.ts'

const PAGE = 'https://quaternius.itch.io/universal-animation-library'
const UPLOAD = '17958403'
const MODEL = 'Universal Animation Library[Standard]/Unreal-Godot/UAL1_Standard.glb'

let ready: Promise<string> | undefined
/** Baja la versión gratuita oficial (CC0) desde itch.io (una vez por corrida) y devuelve el .glb con cuerpo, esqueleto y clips. */
export const animationLibrary = (): Promise<string> => (ready ??= open())

async function open(): Promise<string> {
  const dir = ensureDir(join(CACHE_DIR, 'quaternius'))
  const model = join(dir, MODEL)
  const zip = join(dir, 'ual.zip')
  // El enlace de itch.io es temporal: el hash se anota por la página y el número de archivo.
  await download(`${PAGE}/file/${UPLOAD}`, zip, fromItch)
  // Se vuelve a abrir siempre: lo que se usa sale del paquete controlado.
  const unzip = Bun.spawnSync(['unzip', '-qo', zip, '-d', dir])
  if (unzip.exitCode !== 0 || !existsSync(model)) throw new Error('No se pudo abrir el paquete de Quaternius')
  return model
}

async function fromItch(): Promise<Response> {
  const jar = new Map<string, string>()
  const request = async (url: string, body?: URLSearchParams): Promise<Response> => {
    const cookie = [...jar].map(([key, value]) => `${key}=${value}`).join('; ')
    const response = await fetch(url, { method: body ? 'POST' : 'GET', body: body ?? null, headers: { cookie } })
    if (!response.ok) throw new Error(`itch.io respondió ${response.status}`)
    for (const line of response.headers.getSetCookie()) {
      const [pair = ''] = line.split(';')
      const cut = pair.indexOf('=')
      jar.set(pair.slice(0, cut), pair.slice(cut + 1))
    }
    return response
  }
  const token = async (response: Response): Promise<URLSearchParams> => {
    const value = /name="csrf_token" value="([^"]*)"/.exec(await response.text())?.[1]
    if (!value) throw new Error('itch.io cambió la página de descarga')
    return new URLSearchParams({ csrf_token: value })
  }
  const link = async (url: string, body: URLSearchParams): Promise<string> => {
    const answer = (await (await request(url, body)).json()) as { url?: string }
    if (!answer.url) throw new Error('itch.io no entregó el enlace de descarga')
    return answer.url
  }

  const downloadPage = await link(`${PAGE}/download_url`, await token(await request(PAGE)))
  return fetch(await link(`${PAGE}/file/${UPLOAD}?source=game_download`, await token(await request(downloadPage))))
}
