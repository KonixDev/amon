import {
  BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Color, DataTexture, DataUtils, DoubleSide, HalfFloatType,
  LinearFilter, Mesh, RedFormat, ShaderMaterial, UniformsLib, UniformsUtils, Vector3,
} from 'three'
import type { Scene } from 'three'
import type { World } from '@amon/shared/worldgen'
import type { SharedUniforms } from './atmosphere.ts'
import type { Sky } from './sky.ts'

const VERTEX = /* glsl */`
#include <common>
#include <fog_pars_vertex>
attribute vec3 bank;
varying vec3 vWorld;
varying vec3 vBank;
void main() {
  vec4 world = modelMatrix * vec4( position, 1.0 );
  vWorld = world.xyz;
  vBank = bank;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`

const FRAGMENT = /* glsl */`
#include <common>
#include <fog_pars_fragment>
uniform sampler2D noiseMap;
uniform sampler2D depthMap;
uniform float time, worldSize;
uniform vec3 keyDir, keyColor, ambientColor;
varying vec3 vWorld;
varying vec3 vBank;

vec2 noiseSlope( vec2 p, float e, int channel ) {
  vec4 dx = texture2D( noiseMap, p + vec2( e, 0.0 ) ) - texture2D( noiseMap, p - vec2( e, 0.0 ) );
  vec4 dz = texture2D( noiseMap, p + vec2( 0.0, e ) ) - texture2D( noiseMap, p - vec2( 0.0, e ) );
  return vec2( dx[ channel ], dz[ channel ] );
}

// Siete olas con rumbos parecidos al viento, torcidas por ruido, más un rizo fino.
// Cada una se apaga cuando ya no entra en un píxel: si no, titila.
vec2 slopeAt( vec2 p, float dist ) {
  vec2 warp = ( texture2D( noiseMap, p * 0.0061 + time * 0.0011 ).rg - 0.5 ) * 15.0
    + ( texture2D( noiseMap, p * 0.034 - time * 0.0023 ).ba - 0.5 ) * 2.6;
  float gust = 0.55 + 0.9 * texture2D( noiseMap, p * 0.0023 + time * 0.0016 ).b;
  vec2 q = p + warp;
  vec2 s = vec2( 0.0 );
  float wave = 11.0, turn = 0.55;
  for ( int i = 0; i < 7; i ++ ) {
    vec2 dir = vec2( cos( turn ), sin( turn ) );
    float k = 6.2831853 / wave;
    float phase = dot( dir, q ) * k + sqrt( 9.8 * k ) * time * 0.8 + float( i ) * 1.7;
    s += dir * cos( phase ) * exp( sin( phase ) - 1.0 ) * 0.105 * ( 1.0 - smoothstep( 14.0, 60.0, dist / wave ) );
    wave *= 0.64;
    turn += i % 2 == 0 ? 1.13 : -1.62;
  }
  s += noiseSlope( p * 0.21 + vec2( time * 0.034, time * 0.027 ), 0.008, 3 ) * 0.34 * ( 1.0 - smoothstep( 25.0, 130.0, dist ) );
  s += noiseSlope( p * 0.012 + vec2( time * 0.004, 0.0 ), 0.01, 1 ) * 0.2;
  return s * gust;
}

void main() {
  vec3 view = - normalize( vFogRay );
  float dist = length( vFogRay );
  float river = step( 0.5, vBank.z );
  vec2 uv = ( vWorld.xz + worldSize * 0.5 ) / worldSize;
  float bed = texture2D( depthMap, uv ).r;
  float inside = step( 0.0, min( min( uv.x, uv.y ), min( 1.0 - uv.x, 1.0 - uv.y ) ) );
  float depth = mix( 35.0, - bed, inside );
  float q = 1.0 - vBank.x * vBank.x;
  depth = mix( depth, vBank.y * max( q, 0.0 ), river );
  if ( depth < - 1.5 ) discard;
  depth = max( depth, 0.0 );

  vec2 slope = slopeAt( vWorld.xz, dist );
  float calm = mix( 1.0, 0.35, smoothstep( 60.0, 1400.0, dist ) ) * mix( smoothstep( 0.0, 2.5, depth ) * 0.75 + 0.25, 0.6, river );
  vec3 n = normalize( vec3( - slope.x * calm, 1.0, - slope.y * calm ) );
  if ( view.y < 0.0 ) n = - n;

  float facing = max( dot( n, view ), 0.0 );
  float fresnel = 0.02 + 0.98 * pow( 1.0 - facing, 5.0 );
  // A lo lejos las olas inclinan la superficie hacia el ojo: nunca llega a ser un espejo.
  fresnel *= mix( 1.0, 0.72, smoothstep( 40.0, 900.0, dist ) );
  vec3 r = reflect( - view, n );
  r.y = abs( r.y ) + 0.02;
  vec3 sky = skyColor( normalize( r ) );

  // Lo que devuelve el agua: turquesa gris en lo bajo, casi negro en lo hondo.
  vec3 light = ambientColor * 0.32 + keyColor * max( keyDir.y, 0.0 ) * 0.3;
  vec3 body = mix( vec3( 0.072, 0.118, 0.108 ), vec3( 0.010, 0.027, 0.034 ), 1.0 - exp( - depth * 0.24 ) ) * light;
  vec3 h = normalize( view + keyDir );
  float gloss = mix( 420.0, 90.0, smoothstep( 20.0, 600.0, dist ) );
  vec3 glint = keyColor * pow( max( dot( n, h ), 0.0 ), gloss ) * ( gloss + 8.0 ) * 0.0055 * ( 0.02 + fresnel );
  vec3 color = mix( body, sky * 0.82, fresnel ) + glint;
  float alpha = 1.0 - exp( - depth * mix( 0.85, 1.4, river ) );
  alpha = max( alpha, fresnel * smoothstep( 0.0, 0.25, depth ) );

  // Espuma: borde vivo en la orilla y dos líneas de rompiente que avanzan.
  float chew = texture2D( noiseMap, vWorld.xz * 0.11 + slope * 0.25 + time * 0.006 ).g;
  float fine = texture2D( noiseMap, vWorld.xz * 0.46 - time * 0.012 ).b;
  float swash = 0.16 + 0.12 * sin( time * 0.55 + chew * 5.0 );
  float edge = 1.0 - smoothstep( swash * 0.35, swash + 0.22, depth );
  float wave = sin( depth * 4.6 + time * 0.75 + chew * 4.2 );
  float line = smoothstep( 0.9, 1.0, wave ) * ( 1.0 - smoothstep( 0.4, 1.4, depth ) );
  float foam = max( edge, line * 0.6 ) * smoothstep( 0.42, 0.66, chew * 0.55 + fine * 0.5 );
  foam *= mix( 1.0, 0.25, river ) * smoothstep( 0.0, 0.05, depth );
  foam *= 1.0 - smoothstep( 250.0, 900.0, dist );
  color = mix( color, ( ambientColor * 0.3 + keyColor * max( keyDir.y, 0.05 ) * 0.28 ) * 0.62, foam * 0.8 );
  alpha = max( alpha, foam * 0.75 );
  gl_FragColor = vec4( color, alpha );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

/** Mar y ríos con el mismo material: superficie plana, la ola está en la normal. */
export class Water {
  private readonly material: ShaderMaterial
  private readonly sea: Mesh
  private river: Mesh | null = null

  constructor(private readonly scene: Scene, shared: SharedUniforms) {
    this.material = new ShaderMaterial({
      uniforms: {
        ...UniformsUtils.clone(UniformsLib.fog),
        skyTable: shared.skyTable, noiseMap: shared.noise, time: shared.time,
        depthMap: { value: null }, worldSize: { value: 1 },
        keyDir: { value: new Vector3(0, 1, 0) }, keyColor: { value: new Color() }, ambientColor: { value: new Color() },
      },
      defines: { SKY_FOG: '' },
      vertexShader: VERTEX, fragmentShader: FRAGMENT, fog: true, transparent: true, depthWrite: false, side: DoubleSide,
    })
    const geometry = new BufferGeometry()
    const r = 14000
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-r, 0, -r, -r, 0, r, r, 0, r, r, 0, -r]), 3))
    geometry.setAttribute('bank', new BufferAttribute(new Float32Array(12), 3))
    geometry.setIndex([0, 1, 2, 0, 2, 3])
    this.sea = new Mesh(geometry, this.material)
    this.sea.frustumCulled = false
    this.sea.renderOrder = 20
    scene.add(this.sea)
  }

  /** Con la fase global alcanza para arrancar; la versión fina llega después desde un Worker. */
  setWorld(world: World): void {
    const { n, height } = world.globals
    const data = new Uint16Array(n * n)
    for (let i = 0; i < data.length; i++) data[i] = DataUtils.toHalfFloat(Math.min(Math.max(height[i]!, -40), 8))
    this.material.uniforms['worldSize']!.value = world.params.size
    this.setDepth(data, n)
    this.buildRivers(world.globals.rivers)
  }

  setDepth(data: Uint16Array<ArrayBuffer>, side: number): void {
    const texture = new DataTexture(data, side, side, RedFormat, HalfFloatType)
    texture.minFilter = texture.magFilter = LinearFilter
    texture.wrapS = texture.wrapT = ClampToEdgeWrapping
    texture.needsUpdate = true
    const slot = this.material.uniforms['depthMap']!
    ;(slot.value as DataTexture | null)?.dispose()
    slot.value = texture
  }

  private buildRivers(segments: Float32Array): void {
    const position: number[] = []
    const bank: number[] = []
    const index: number[] = []
    for (let o = 0; o < segments.length; o += 8) {
      const [x0, y0, z0, w0] = [segments[o]!, segments[o + 2]!, segments[o + 1]!, segments[o + 3]!]
      const [x1, y1, z1, w1] = [segments[o + 4]!, segments[o + 6]!, segments[o + 5]!, segments[o + 7]!]
      if (y0 <= 0.02 && y1 <= 0.02) continue
      const length = Math.hypot(x1 - x0, z1 - z0)
      if (length < 0.01) continue
      const dx = (x1 - x0) / length
      const dz = (z1 - z0) / length
      // Un poco más largo y más ancho que el tramo: tapa los codos y el borde lo corta el terreno.
      for (const [x, y, z, w, along] of [[x0, y0, z0, w0, -0.5], [x1, y1, z1, w1, 0.5]] as const) {
        const reach = w + 0.7
        const base = position.length / 3
        for (const side of [-1, 1]) {
          position.push(x - dz * reach * side + dx * along * w * 0.6, Math.max(y, 0.01) - 0.02, z + dx * reach * side + dz * along * w * 0.6)
          bank.push((side * reach) / w, 0.3 + w * 0.14, 1)
        }
        if (along > 0) index.push(base - 2, base - 1, base, base - 1, base + 1, base)
      }
    }
    if (index.length === 0) return
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
    geometry.setAttribute('bank', new BufferAttribute(new Float32Array(bank), 3))
    geometry.setIndex(index)
    this.river = new Mesh(geometry, this.material)
    this.river.renderOrder = 19
    this.scene.add(this.river)
  }

  update(sky: Sky, x: number, z: number): void {
    // Clavado a una grilla para que las coordenadas interpoladas no bailen.
    this.sea.position.set(Math.round(x / 64) * 64, 0, Math.round(z / 64) * 64)
    const u = this.material.uniforms
    ;(u['keyDir']!.value as Vector3).copy(sky.keyDirection)
    ;(u['keyColor']!.value as Color).copy(sky.keyColor)
    ;(u['ambientColor']!.value as Color).copy(sky.ambient.color)
  }

  dispose(): void {
    ;(this.material.uniforms['depthMap']!.value as DataTexture | null)?.dispose()
    this.material.dispose()
    this.sea.geometry.dispose()
    this.river?.geometry.dispose()
  }
}
