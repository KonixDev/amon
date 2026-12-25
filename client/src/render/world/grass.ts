import { BufferAttribute, DoubleSide, Frustum, Group, InstancedBufferGeometry, Mesh, MeshStandardMaterial, Sphere } from 'three'
import type { GrassCell } from '../../workers/messages.ts'
import { GRASS_CELLS } from '../../workers/messages.ts'
import { SECTOR_SIZE } from '@amon/shared/config'
import type { Quality } from '../api.ts'
import { patch, withSky } from './atmosphere.ts'
import type { SharedUniforms } from './atmosphere.ts'
import { FOLIAGE_NORMAL } from './models.ts'
import { setBuffer, sphereVisible } from './terrain.ts'
import { InstancedBuffer } from './vegetation.ts'
import { squareDistance } from './rings.ts'

export const GRASS: Record<Quality, { reach: number; perMetre: number }> = {
  low: { reach: 28, perMetre: 1.6 }, medium: { reach: 46, perMetre: 3.2 }, high: { reach: 60, perMetre: 4.5 },
}
const CELL = SECTOR_SIZE / GRASS_CELLS

/** Mata de hojas curvas: cada una es un triángulo largo con un quiebre. */
function tuft(blades: number): { position: Float32Array; index: number[] } {
  const position: number[] = []
  const index: number[] = []
  for (let b = 0; b < blades; b++) {
    const a = b * 2.399
    const r = 0.04 + 0.24 * Math.sqrt(b / blades)
    const x = Math.cos(a) * r
    const z = Math.sin(a) * r
    const h = 0.26 + ((b * 7) % 5) * 0.055
    const w = 0.009 + ((b * 3) % 4) * 0.002
    const lx = Math.cos(a + 0.6) * h * 0.42
    const lz = Math.sin(a + 0.6) * h * 0.42
    const sx = -Math.sin(a + 0.6) * w
    const sz = Math.cos(a + 0.6) * w
    const base = position.length / 3
    position.push(x - sx, 0, z - sz, x + sx, 0, z + sz)
    position.push(x + lx * 0.35 - sx * 0.8, h * 0.6, z + lz * 0.35 - sz * 0.8, x + lx * 0.35 + sx * 0.8, h * 0.6, z + lz * 0.35 + sz * 0.8)
    position.push(x + lx, h, z + lz)
    index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4)
  }
  return { position: new Float32Array(position), index }
}

interface Patch { mesh: Mesh<InstancedBufferGeometry, MeshStandardMaterial>; buffers: WebGLBuffer[]; capacity: number }
interface Placed { patch: Patch; x: number; z: number; y: number }

/** Pasto solo cerca. Las celdas se reciclan; el color sale del suelo que tienen debajo. */
export class Grass {
  readonly group = new Group()
  readonly reach: number
  readonly perMetre: number
  private readonly material: MeshStandardMaterial
  private readonly cells = new Map<number, Placed[]>()
  private readonly free: Patch[] = []
  private readonly sphere = new Sphere()
  private readonly blade: { position: BufferAttribute; normal: BufferAttribute; index: BufferAttribute }

  constructor(private readonly gl: WebGL2RenderingContext, quality: Quality, shared: SharedUniforms, average: number[]) {
    this.reach = GRASS[quality].reach
    this.perMetre = GRASS[quality].perMetre
    const shape = tuft(quality === 'low' ? 6 : 12)
    const up = new Float32Array(shape.position.length)
    for (let i = 1; i < up.length; i += 3) up[i] = 1
    this.blade = {
      position: new BufferAttribute(shape.position, 3), normal: new BufferAttribute(up, 3),
      index: new BufferAttribute(new Uint16Array(shape.index), 1),
    }
    const tone = (k: number): number[] => [0, 1, 2].map((j) => average[k * 3 + j]!)
    this.material = new MeshStandardMaterial({ roughness: 0.95, metalness: 0, side: DoubleSide })
    withSky(this.material, shared, 'amon-grass', (shader) => {
      Object.assign(shader.uniforms, {
        time: shared.time, noiseMap: shared.noise, reach: { value: this.reach },
        toneGrass: { value: tone(0) }, toneDry: { value: tone(1) }, toneForest: { value: tone(3) },
      })
      let v = patch(shader.vertexShader, '#include <common>', `#include <common>
        attribute vec4 place; attribute vec4 tint;
        uniform float time, reach; uniform sampler2D noiseMap;
        uniform vec3 toneGrass, toneDry, toneForest;
        varying vec3 vTone; varying float vTip;`)
      v = patch(v, '#include <begin_vertex>', `
        float away = distance( cameraPosition, place.xyz );
        // Se achica hacia el borde, cada mata en su momento: no se ve dónde termina.
        float keep = 1.0 - smoothstep( reach * ( 0.45 + 0.4 * tint.w ), reach * ( 0.62 + 0.38 * tint.w ), away );
        float angle = tint.w * 6.2831853;
        mat2 turn = mat2( cos( angle ), sin( angle ), - sin( angle ), cos( angle ) );
        vec3 transformed = position * place.w * keep;
        transformed.y *= 0.75 + 0.7 * fract( tint.w * 7.0 );
        transformed.xz = turn * transformed.xz;
        float gust = texture2D( noiseMap, place.xz * 0.012 + vec2( time * 0.06, time * 0.022 ) ).r;
        float bend = position.y * position.y * keep * ( gust * 1.5 + 0.18 * sin( time * 2.7 + place.x * 0.9 + place.z * 0.7 ) );
        transformed += vec3( bend * 0.9, - bend * 0.25, bend * 0.45 );
        transformed += place.xyz;
        vTip = clamp( position.y / 0.4, 0.0, 1.0 );
        float sum = max( tint.x + tint.y + tint.z, 0.05 );
        vTone = ( toneGrass * tint.x + toneDry * tint.y + toneForest * tint.z ) / sum;
        float macro = texture2D( noiseMap, place.xz * 0.0037 ).r * 0.6 + texture2D( noiseMap, place.xz * 0.029 ).g * 0.4;
        vTone *= mix( 0.74, 1.24, macro ) * ( 0.85 + 0.35 * fract( tint.w * 13.0 ) );`)
      shader.vertexShader = v
      let f = patch(shader.fragmentShader, '#include <common>', '#include <common>\nvarying vec3 vTone; varying float vTip;')
      f = patch(f, '#include <map_fragment>', 'diffuseColor.rgb = vTone * mix( 0.5, 1.15, vTip );')
      f = patch(f, '#include <normal_fragment_begin>', FOLIAGE_NORMAL)
      shader.fragmentShader = f
    })
    this.material.shadowSide = DoubleSide
  }

  has(key: number): boolean { return this.cells.has(key) }
  keys(): IterableIterator<number> { return this.cells.keys() }

  private take(count: number): Patch {
    const at = this.free.findIndex((p) => p.capacity >= count)
    if (at >= 0) return this.free.splice(at, 1)[0]!
    const { gl } = this
    const capacity = Math.ceil(CELL * CELL * this.perMetre)
    const geometry = new InstancedBufferGeometry()
    geometry.setAttribute('position', this.blade.position)
    geometry.setAttribute('normal', this.blade.normal)
    geometry.setIndex(this.blade.index)
    const buffers = [16, 4].map((bytes, i) => {
      const buffer = gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, capacity * bytes, gl.DYNAMIC_DRAW)
      setBuffer(geometry, i === 0 ? 'place' : 'tint',
        new InstancedBuffer(buffer, i === 0 ? gl.FLOAT : gl.UNSIGNED_BYTE, 4, i === 0 ? 4 : 1, capacity, i === 1))
      return buffer
    })
    gl.bindBuffer(gl.ARRAY_BUFFER, null)
    const mesh = new Mesh(geometry, this.material)
    mesh.frustumCulled = false
    mesh.receiveShadow = true
    mesh.visible = false
    this.group.add(mesh)
    return { mesh, buffers, capacity }
  }

  steps(key: number, sx: number, sz: number, worldSize: number, cells: GrassCell[]): (() => void)[] {
    const placed: Placed[] = []
    this.cells.set(key, placed)
    return cells.flatMap((cell, i) => {
      if (cell.count === 0) return []
      return [() => {
        // El sector se pudo soltar mientras esperaba su turno.
        if (this.cells.get(key) !== placed) return
        const { gl } = this
        const patchMesh = this.take(cell.count)
        gl.bindBuffer(gl.ARRAY_BUFFER, patchMesh.buffers[0]!)
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, cell.place, 0, cell.count * 4)
        gl.bindBuffer(gl.ARRAY_BUFFER, patchMesh.buffers[1]!)
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, cell.tint, 0, cell.count * 4)
        gl.bindBuffer(gl.ARRAY_BUFFER, null)
        patchMesh.mesh.geometry.instanceCount = cell.count
        placed.push({
          patch: patchMesh, y: cell.place[1]!,
          x: sx * SECTOR_SIZE - worldSize / 2 + (i % GRASS_CELLS) * CELL,
          z: sz * SECTOR_SIZE - worldSize / 2 + Math.floor(i / GRASS_CELLS) * CELL,
        })
      }]
    })
  }

  remove(key: number): void {
    for (const { patch: p } of this.cells.get(key) ?? []) {
      p.mesh.visible = false
      this.free.push(p)
    }
    this.cells.delete(key)
  }

  update(frustum: Frustum, x: number, z: number): void {
    for (const list of this.cells.values()) {
      for (const c of list) {
        c.patch.mesh.visible = squareDistance(c.x, c.z, CELL, x, z) < this.reach &&
          sphereVisible(frustum, this.sphere, c.x + CELL / 2, c.y, c.z + CELL / 2, 34)
      }
    }
  }

  dispose(): void { this.material.dispose() }
}
