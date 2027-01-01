/**
 * Busca en los modelos de los sitios lo que desde afuera se ve del revés: el juego no dibuja la espalda de una cara, así que esa pared
 * desaparece, deja en el aire lo que lleva encima y se ve lo de atrás.
 *
 *   bun tools/assets/src/site-check.ts [archivo.glb …]      sin archivos, los de `assets/models/sites`
 */
import { readdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { gltfIO } from './glb.ts'
import { ASSETS_DIR } from './paths.ts'

export interface SiteMesh {
  /** 9 por triángulo, en metros. */
  corners: Float32Array
  /** Uno por triángulo: ¿se dibuja también del revés? */
  double: Uint8Array
  /** Uno por triángulo: lugar en `parts`. */
  part: Uint16Array
  /** `trozo material`. */
  parts: string[]
}

/** Un nivel de detalle entero (0 = de cerca, 1 = de lejos), como lo arma `world/sites.blood`. */
export async function readSite(path: string, level: 0 | 1): Promise<SiteMesh> {
  const document = await (await gltfIO()).read(path)
  const corners: number[] = []
  const double: number[] = []
  const part: number[] = []
  const parts: string[] = []
  for (const top of document.getRoot().listNodes()) {
    if (!new RegExp(`(^|_)LOD${level}$`).test(top.getName())) continue
    top.traverse((node) => {
      const m = node.getWorldMatrix()
      // Los niveles lejanos pueden venir con escala 0.
      const flat = Math.hypot(m[0], m[1], m[2]) < 1e-6
      for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
        const position = primitive.getAttribute('POSITION')
        if (!position) continue
        const material = primitive.getMaterial()
        const name = `${top.getName().split('_LOD')[0]} ${material?.getName() ?? '?'}`
        let at = parts.indexOf(name)
        if (at < 0) at = parts.push(name) - 1
        const both = material?.getDoubleSided() === true || material?.getAlphaMode() === 'BLEND' || material?.getName() === 'glass_dirty'
        const indices = primitive.getIndices()
        const count = indices?.getCount() ?? position.getCount()
        const p = [0, 0, 0]
        for (let i = 0; i < count; i++) {
          position.getElement(indices ? indices.getScalar(i) : i, p)
          const [x, y, z] = p as [number, number, number]
          if (flat) corners.push(x, y, z)
          else corners.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14])
          if (i % 3 === 0) { double.push(both ? 1 : 0); part.push(at) }
        }
      }
    })
  }
  return { corners: Float32Array.from(corners), double: Uint8Array.from(double), part: Uint16Array.from(part), parts }
}

export interface Behind {
  /** De lo que se ve del sitio desde afuera, qué parte es el revés de algo. */
  share: number
  /** Lo peor en una sola dirección, en m², y desde qué grado. */
  worst: number
  from: number
  /** Los trozos que más aportan: m² del revés en promedio por dirección, y qué parte es de lo que se ve de ellos. */
  parts: [name: string, area: number, share: number][]
}

/** Una chapa o una tela son dos caras a pocos centímetros: si detrás del revés hay algo dibujado a menos de estos metros, no se nota. */
const THICK = 0.3

/** Mira el sitio de lejos desde `turns` direcciones, `tilt` radianes por encima del suelo, y cuenta lo que se ve del revés. `pixel` en metros; `thick`, cuán atrás puede quedar lo que tapa al revés. */
export function seenFromBehind(mesh: SiteMesh, tilt = 0, turns = 24, pixel = 0.2, thick = THICK): Behind {
  const { corners, double, part, parts } = mesh
  let reach = 0
  let high = 0
  for (let i = 0; i < corners.length; i += 3) {
    reach = Math.max(reach, Math.hypot(corners[i]!, corners[i + 2]!))
    high = Math.max(high, corners[i + 1]!)
  }
  const width = Math.ceil(reach * 2 / pixel) + 2
  const [rise, lie] = [Math.sin(tilt), Math.cos(tilt)]
  // Con la cámara inclinada, lo que está adelante baja en la imagen.
  const drop = reach * rise
  const height = Math.ceil((high * lie + drop * 2) / pixel) + 2
  // Lo más cercano, mire para donde mire, con su triángulo + 1; y lo más cercano de lo que el juego sí dibuja.
  const depth = new Float32Array(width * height)
  const seen = new Int32Array(width * height)
  const drawn = new Float32Array(width * height)
  const [across, up, toward] = [new Float64Array(part.length * 3), new Float64Array(part.length * 3), new Float64Array(part.length * 3)]
  const areas = new Float64Array(parts.length)
  const whole = new Float64Array(parts.length)
  let [all, wrong, worst, from] = [0, 0, 0, 0]
  for (let turn = 0; turn < turns; turn++) {
    const angle = turn / turns * Math.PI * 2
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)]
    depth.fill(-Infinity)
    seen.fill(0)
    drawn.fill(-Infinity)
    // El ojo está en (sin, cos): `across` a la derecha, `up` para arriba (en píxeles) y `toward` hacia el ojo (en metros).
    for (let i = 0, o = 0; o < corners.length; i++, o += 3) {
      const near = corners[o]! * sin + corners[o + 2]! * cos
      across[i] = (corners[o]! * cos - corners[o + 2]! * sin + reach) / pixel
      up[i] = (corners[o + 1]! * lie - near * rise + drop) / pixel
      toward[i] = corners[o + 1]! * rise + near * lie
    }
    for (let t = 0; t < part.length; t++) {
      const [ax, ay, az] = [across[t * 3]!, up[t * 3]!, toward[t * 3]!]
      const [bx, by, bz] = [across[t * 3 + 1]!, up[t * 3 + 1]!, toward[t * 3 + 1]!]
      const [cx, cy, cz] = [across[t * 3 + 2]!, up[t * 3 + 2]!, toward[t * 3 + 2]!]
      const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
      if (Math.abs(area) < 1e-9) continue
      const shows = area > 0 || double[t] === 1
      const x1 = Math.min(width - 1, Math.floor(Math.max(ax, bx, cx)))
      const y1 = Math.min(height - 1, Math.floor(Math.max(ay, by, cy)))
      for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy))); y <= y1; y++) {
        for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= x1; x++) {
          const kb = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / area
          const kc = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / area
          if (kb < 0 || kc < 0 || kb + kc > 1) continue
          const far = az + (bz - az) * kb + (cz - az) * kc
          // Lo que está bajo tierra lo tapa el suelo.
          if ((y * pixel - drop) * lie + far * rise < 0) continue
          const at = y * width + x
          if (far > depth[at]!) { depth[at] = far; seen[at] = t + 1 }
          if (shows && far > drawn[at]!) drawn[at] = far
        }
      }
    }
    let [here, back] = [0, 0]
    for (let i = 0; i < seen.length; i++) {
      if (seen[i] === 0) continue
      const at = part[seen[i]! - 1]!
      here++
      whole[at]! += pixel * pixel
      if (drawn[i]! < depth[i]! - thick) { back++; areas[at]! += pixel * pixel }
    }
    all += here
    wrong += back
    if (back * pixel * pixel > worst) [worst, from] = [back * pixel * pixel, Math.round(turn / turns * 360)]
  }
  const ranked = parts.map((name, i): [string, number, number] => [name, areas[i]! / turns, areas[i]! / Math.max(whole[i]!, 1e-9)]).filter(([, area]) => area > 0).sort((a, b) => b[1] - a[1])
  return { share: wrong / Math.max(all, 1), worst, from, parts: ranked }
}

/**
 * Un trozo se da por roto con más de `WRONG_AREA` m² del revés, en promedio por dirección, si además son buena parte de lo que se ve de
 * él; o con más de `WRONG_ANYWAY`, aunque comparta trozo y material con algo tan grande que casi no se note en la cuenta.
 */
export const WRONG_AREA = 1.2
export const WRONG_SHARE = 0.25
export const WRONG_ANYWAY = 2.5
export const isWrong = (area: number, share: number): boolean => area > WRONG_ANYWAY || (area > WRONG_AREA && share > WRONG_SHARE)
/** Desde dónde se mira: parado afuera y desde una loma. */
export const TILTS = [0, 0.5] as const

if (import.meta.main) {
  const folder = join(ASSETS_DIR, 'models', 'sites')
  const files = process.argv.length > 2 ? process.argv.slice(2) : readdirSync(folder).filter((name) => name.endsWith('.glb')).map((name) => join(folder, name))
  for (const file of files) {
    for (const level of [0, 1] as const) {
      const mesh = await readSite(file, level)
      console.log(`${basename(file, '.glb')} nivel ${level}: ${mesh.part.length} triángulos`)
      for (const tilt of TILTS) {
        const back = seenFromBehind(mesh, tilt)
        console.log(`  ${tilt === 0 ? 'parado afuera' : 'desde arriba'}: ${(back.share * 100).toFixed(2)} % del revés, hasta ${back.worst.toFixed(0)} m² a ${back.from}°`)
        for (const [name, area, share] of back.parts) if (isWrong(area, share)) console.log(`    ROTO ${name}: ${area.toFixed(1)} m², ${(share * 100).toFixed(0)} % de lo que se ve de él`)
      }
    }
  }
}
