import {
  BufferGeometry, Frustum, GLBufferAttribute, Mesh, MeshStandardMaterial, Sphere, Uint16BufferAttribute, Vector3,
} from 'three'
import type { Group } from 'three'
import { TILE_VERTICES, tileIndices, tileViews } from '../../workers/tile-mesh.ts'
import { patch, withSky } from './atmosphere.ts'
import type { SharedUniforms } from './atmosphere.ts'
import type { TerrainTextures } from './textures.ts'

const FRAGMENT_PARS = /* glsl */`
precision highp sampler2DArray;
uniform sampler2DArray groundColor;
uniform sampler2DArray groundDetail;
uniform sampler2D noiseMap;
uniform float groundScale[ 8 ];
uniform vec3 groundTint[ 8 ];
uniform vec2 forestFade;
varying vec4 vMatA;
varying vec4 vMatB;
varying vec3 vWorld;
varying vec3 vWorldNormal;
vec3 gAlbedo; vec3 gNormal; float gRough; float gAo;

void groundSample( int layer, vec2 p, vec2 dx, vec2 dy, float far, out vec4 c, out vec4 d ) {
  float s = groundScale[ layer ];
  vec3 uv = vec3( p * s, float( layer ) );
  // Segunda escala, girada: rompe la cuadrícula y manda a lo lejos.
  mat2 turn = mat2( 0.788, 0.616, -0.616, 0.788 ) * ( s * 0.143 );
  vec3 uv2 = vec3( turn * p, float( layer ) );
  dx *= 0.7; dy *= 0.7;
  vec4 c1 = textureGrad( groundColor, uv, dx * s, dy * s );
  vec4 d1 = textureGrad( groundDetail, uv, dx * s, dy * s );
  vec4 c2 = textureGrad( groundColor, uv2, turn * dx, turn * dy );
  vec4 d2 = textureGrad( groundDetail, uv2, turn * dx, turn * dy );
  // La proporción varía de lugar en lugar: ninguna repetición queda entera.
  float share = clamp( 0.3 + 0.4 * far + ( texture2D( noiseMap, p * 0.041 ).b - 0.5 ) * 1.1, 0.0, 0.92 );
  c = mix( c1, c2, share );
  d = mix( d1, d2, share );
}

void groundAdd( int layer, float w, vec3 n, vec3 axis, vec2 dx, vec2 dy, vec3 dpx, vec3 dpy, float far, inout float total ) {
  if ( w < 0.012 ) return;
  vec4 c, d; vec3 bump;
  if ( layer == 5 || layer == 2 ) {
    // Triplanar: en los acantilados la textura no se estira.
    c = vec4( 0.0 ); d = vec4( 0.0 ); bump = vec3( 0.0 );
    vec4 ct, dt;
    if ( axis.y > 0.02 ) {
      groundSample( layer, vWorld.xz, dx, dy, far, ct, dt );
      c += ct * axis.y; d += dt * axis.y; bump += vec3( dt.x - 0.5, 0.0, 0.5 - dt.y ) * axis.y;
    }
    if ( axis.x > 0.02 ) {
      groundSample( layer, vec2( vWorld.z, - vWorld.y ), vec2( dpx.z, - dpx.y ), vec2( dpy.z, - dpy.y ), far, ct, dt );
      c += ct * axis.x; d += dt * axis.x; bump += vec3( 0.0, dt.y - 0.5, dt.x - 0.5 ) * axis.x;
    }
    if ( axis.z > 0.02 ) {
      groundSample( layer, vec2( vWorld.x, - vWorld.y ), vec2( dpx.x, - dpx.y ), vec2( dpy.x, - dpy.y ), far, ct, dt );
      c += ct * axis.z; d += dt * axis.z; bump += vec3( dt.x - 0.5, dt.y - 0.5, 0.0 ) * axis.z;
    }
  } else {
    groundSample( layer, vWorld.xz, dx, dy, far, c, d );
    bump = vec3( d.x - 0.5, 0.0, 0.5 - d.y );
  }
  // Mezcla por altura: asoma primero lo que sobresale (piedras antes que tierra).
  float k = w * exp2( ( d.a - 0.5 ) * 7.0 * ( 1.0 - far * 0.7 ) );
  c.rgb *= groundTint[ layer ];
  // Donde ya no se dibujan árboles, el suelo del bosque toma el color de las copas.
  if ( layer == 3 ) c.rgb = mix( c.rgb, vec3( 0.021, 0.034, 0.021 ), smoothstep( forestFade.x, forestFade.y, length( vFogRay ) ) );
  gAlbedo += c.rgb * k; gAo += c.a * k; gRough += d.b * k; gNormal += bump * k;
  total += k;
}
`

const FRAGMENT_MAIN = /* glsl */`
{
  vec3 n = normalize( vWorldNormal );
  vec3 dpx = dFdx( vWorld ), dpy = dFdy( vWorld );
  float dist = length( vFogRay );
  float far = smoothstep( 12.0, 170.0, dist );
  vec3 axis = pow( abs( n ), vec3( 5.0 ) );
  axis /= axis.x + axis.y + axis.z;
  gAlbedo = vec3( 0.0 ); gNormal = vec3( 0.0 ); gRough = 0.0; gAo = 0.0;
  vec4 macro = texture2D( noiseMap, vWorld.xz * 0.0037 );
  vec4 meso = texture2D( noiseMap, vWorld.xz * 0.029 );
  // Los bordes entre materiales se rompen con ruido: la grilla de 1 m (o 16 m) no se adivina.
  vec4 a = max( vMatA + vMatA * ( 1.0 - vMatA ) * ( meso - 0.5 ) * 2.4, 0.0 );
  vec4 b = max( vMatB + vMatB * ( 1.0 - vMatB ) * ( meso.wzyx - 0.5 ) * 2.4, 0.0 );
  float total = 1e-5;
  for ( int i = 0; i < 4; i ++ ) {
    groundAdd( i, a[ i ], n, axis, dpx.xz, dpy.xz, dpx, dpy, far, total );
    groundAdd( i + 4, b[ i ], n, axis, dpx.xz, dpy.xz, dpx, dpy, far, total );
  }
  gAlbedo /= total; gNormal /= total; gRough /= total; gAo /= total;
  gAlbedo *= mix( 0.74, 1.24, macro.r * 0.6 + meso.g * 0.4 );
  gAlbedo = mix( gAlbedo, gAlbedo * vec3( 1.09, 1.0, 0.86 ), macro.b );
  // Relieve de escala media: sostiene la luz donde la textura ya se promedió.
  vec2 hill = ( texture2D( noiseMap, vWorld.xz * 0.011 ).rg - 0.5 ) + ( texture2D( noiseMap, vWorld.xz * 0.053 ).ba - 0.5 ) * 0.6;
  gNormal = gNormal * mix( 3.0, 1.5, far ) + vec3( hill.x, 0.0, hill.y ) * mix( 0.1, 0.45, far );
  // Tierra y pasto no brillan contra el sol bajo.
  gRough = max( gRough, 0.86 );
  // Arena mojada y fondo.
  float wet = 1.0 - smoothstep( 0.15, 0.95, vWorld.y + ( meso.r - 0.5 ) * 0.5 );
  gAlbedo *= mix( 1.0, 0.5, wet );
  gRough = mix( gRough, 0.42, wet * 0.75 );
  gNormal = normalize( n + gNormal * ( 1.0 - wet * 0.5 ) );
  diffuseColor.rgb = gAlbedo;
}
`

export function createTerrainMaterial(textures: TerrainTextures, shared: SharedUniforms, treesEnd: number): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 1, metalness: 0 })
  withSky(material, shared, 'amon-terrain', (shader) => {
    Object.assign(shader.uniforms, {
      groundColor: { value: textures.color }, groundDetail: { value: textures.detail }, noiseMap: shared.noise,
      groundScale: { value: textures.meters.map((m) => 1 / m) }, groundTint: { value: textures.tint },
      forestFade: { value: [treesEnd * 0.6, treesEnd * 0.95] },
    })
    let v = shader.vertexShader
    v = patch(v, '#include <common>', `#include <common>
      attribute vec4 matA; attribute vec4 matB;
      varying vec4 vMatA; varying vec4 vMatB; varying vec3 vWorld; varying vec3 vWorldNormal;`)
    v = patch(v, '#include <begin_vertex>', `#include <begin_vertex>
      vMatA = matA; vMatB = matB; vWorldNormal = normal;
      vWorld = ( modelMatrix * vec4( position, 1.0 ) ).xyz;`)
    shader.vertexShader = v
    let f = shader.fragmentShader
    f = patch(f, '#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${FRAGMENT_PARS}`)
    f = patch(f, '#include <map_fragment>', FRAGMENT_MAIN)
    f = patch(f, '#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( gRough, 0.32, 1.0 );')
    f = patch(f, '#include <normal_fragment_maps>', 'normal = normalize( ( viewMatrix * vec4( gNormal, 0.0 ) ).xyz );')
    f = patch(f, '#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= gAo; reflectedLight.indirectSpecular *= gAo;')
    shader.fragmentShader = f
  })
  return material
}

/** Una baldosa en la GPU. Los buffers se reciclan: nunca se borran durante el juego. */
export interface TileMesh {
  mesh: Mesh<BufferGeometry, MeshStandardMaterial>
  buffers: WebGLBuffer[]
}

/** Three.js acepta buffers propios; sus tipos todavía no lo dicen. */
export function setBuffer(geometry: BufferGeometry, name: string, attribute: GLBufferAttribute): void {
  const attributes: Record<string, unknown> = geometry.attributes
  attributes[name] = attribute
}

const LAYOUT = [
  { name: 'position', size: 3, bytes: 12 },
  { name: 'normal', size: 4, bytes: 4 },
  { name: 'matA', size: 4, bytes: 4 },
  { name: 'matB', size: 4, bytes: 4 },
] as const

export class TilePool {
  private readonly free: TileMesh[] = []
  private readonly index = new Uint16BufferAttribute(tileIndices(), 1)
  created = 0

  constructor(private readonly gl: WebGL2RenderingContext, private readonly group: Group, private readonly material: MeshStandardMaterial) {}

  /** Reserva memoria de antemano, así crear buffers no cuesta mientras se corre. */
  reserve(count: number): void {
    const made = Array.from({ length: count }, () => this.create())
    this.free.push(...made)
  }

  private create(): TileMesh {
    const { gl } = this
    const geometry = new BufferGeometry()
    const buffers = LAYOUT.map((part) => {
      const buffer = gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, TILE_VERTICES * part.bytes, gl.DYNAMIC_DRAW)
      const type = part.name === 'position' ? gl.FLOAT : part.name === 'normal' ? gl.BYTE : gl.UNSIGNED_BYTE
      setBuffer(geometry, part.name, new GLBufferAttribute(
        buffer, type, part.size, part.name === 'position' ? 4 : 1, TILE_VERTICES, part.name !== 'position'))
      return buffer
    })
    gl.bindBuffer(gl.ARRAY_BUFFER, null)
    geometry.setIndex(this.index)
    geometry.boundingSphere = new Sphere()
    const mesh = new Mesh(geometry, this.material)
    mesh.visible = false
    mesh.receiveShadow = true
    mesh.matrixAutoUpdate = false
    this.group.add(mesh)
    this.created++
    return { mesh, buffers }
  }

  take(): TileMesh { return this.free.pop() ?? this.create() }

  release(tile: TileMesh): void {
    tile.mesh.visible = false
    this.free.push(tile)
  }

  /** Un paso por atributo: así una baldosa se puede repartir entre dos cuadros. */
  uploadSteps(tile: TileMesh, data: ArrayBuffer, x: number, z: number, size: number, min: number, max: number): (() => void)[] {
    const { gl } = this
    const views = tileViews(data)
    const steps = LAYOUT.map((part, i) => () => {
      gl.bindBuffer(gl.ARRAY_BUFFER, tile.buffers[i]!)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, views[part.name])
      gl.bindBuffer(gl.ARRAY_BUFFER, null)
    })
    steps.push(() => {
      const { mesh } = tile
      mesh.position.set(x, 0, z)
      mesh.updateMatrix()
      mesh.updateMatrixWorld(true)
      const sphere = mesh.geometry.boundingSphere!
      sphere.center.set(size / 2, (min + max) / 2, size / 2)
      sphere.radius = Math.hypot(size / 2, size / 2, (max - min) / 2)
      // La sombra de las baldosas lejanas no llega a ninguna cascada.
      mesh.castShadow = size <= 128
    })
    return steps
  }
}

const corner = new Vector3()
export function sphereVisible(frustum: Frustum, sphere: Sphere, x: number, y: number, z: number, radius: number): boolean {
  sphere.center.copy(corner.set(x, y, z))
  sphere.radius = radius
  return frustum.intersectsSphere(sphere)
}
