import {
  BackSide, Color, DataTexture, DataUtils, DirectionalLight, Fog, HalfFloatType, HemisphereLight,
  LinearFilter, Mesh, OrthographicCamera, RGBAFormat, RepeatWrapping, Scene, ShaderMaterial, SphereGeometry,
  Vector3,
} from 'three'
import type { PerspectiveCamera } from 'three'
import type { Quality } from '../api.ts'
import { SKY_LOOKUP } from './atmosphere.ts'
import type { SharedUniforms } from './atmosphere.ts'
import { skyRadiance, sunTransmittance } from './scattering.ts'
import type { Vec3 } from './scattering.ts'

const TABLE_W = 64
const TABLE_H = 48
/** Medio lado de cada cascada, en metros. */
const CASCADES: Record<Quality, { half: number[]; map: number }> = {
  low: { half: [16, 60], map: 1024 },
  medium: { half: [14, 48, 180], map: 2048 },
  high: { half: [12, 45, 190], map: 2048 },
}
const LATITUDE = 0.74
const clamp01 = (v: number): number => Math.min(Math.max(v, 0), 1)
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** Sol en el hemisferio sur: sale por el este (+x), pasa por el norte (-z) y anda bajo. */
export function sunDirection(day: number, out: Vector3): Vector3 {
  const h = (day - 0.5) * Math.PI * 2
  return out.set(-Math.sin(h), Math.cos(h) * Math.sin(LATITUDE) + 0.07, -Math.cos(h) * Math.cos(LATITUDE)).normalize()
}

export class Sky {
  readonly lights: DirectionalLight[] = []
  readonly table: DataTexture
  readonly fog = new Fog(0xffffff, 0.0002, 160)
  readonly sun = new Vector3()
  /** Astro que alumbra ahora (sol o luna) y su color. */
  readonly keyDirection = new Vector3(0, 1, 0)
  readonly keyColor = new Color()
  exposure = 1
  /** 0 de noche, 1 de día. */
  daylight = 1
  readonly ambient = new HemisphereLight(0xffffff, 0x444444, 1)
  private readonly dome: Mesh<SphereGeometry, ShaderMaterial>
  private readonly halves: number[]
  private readonly back = new Uint16Array(TABLE_W * TABLE_H * 4)
  private readonly linear = new Float32Array(TABLE_W * TABLE_H * 3)
  private row = TABLE_H
  private readonly tableSun = new Vector3(0, -2, 0)
  private readonly rowSun: Vec3 = [0, 1, 0]
  private day = 0.5
  private frameCount = 0
  private readonly right = new Vector3()
  private readonly up = new Vector3()
  private readonly centre = new Vector3()

  constructor(scene: Scene, quality: Quality, shared: SharedUniforms) {
    this.table = shared.skyTable.value
    const cascade = CASCADES[quality]
    this.halves = cascade.half
    cascade.half.forEach((half, i) => {
      const light = new DirectionalLight(0xffffff, 1)
      light.castShadow = true
      const camera = light.shadow.camera as OrthographicCamera
      camera.left = camera.bottom = -half
      camera.right = camera.top = half
      camera.near = 1
      camera.far = 900
      light.shadow.mapSize.set(cascade.map, cascade.map)
      light.shadow.radius = [2.2, 1.6, 1.1][i] ?? 1
      light.shadow.bias = -0.00006 * (1 + i)
      light.shadow.normalBias = [0.03, 0.08, 0.35][i] ?? 0.3
      light.shadow.autoUpdate = false
      light.shadow.needsUpdate = true
      this.lights.push(light)
      scene.add(light, light.target)
    })
    scene.add(this.ambient)
    scene.fog = this.fog
    this.dome = new Mesh(new SphereGeometry(1, 48, 32), new ShaderMaterial({
      side: BackSide, depthWrite: false, depthTest: true, fog: false,
      uniforms: {
        skyTable: shared.skyTable, noiseMap: shared.noise, time: shared.time,
        sunDir: { value: this.sun }, moonDir: { value: new Vector3() },
        sunColor: { value: new Color() }, night: { value: 0 }, cloudLight: { value: new Color() },
        cloudDark: { value: new Color() },
      },
      vertexShader: /* glsl */`
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */`
        #include <common>
        ${SKY_LOOKUP}
        uniform sampler2D noiseMap;
        uniform float time, night;
        uniform vec3 sunDir, moonDir, sunColor, cloudLight, cloudDark;
        varying vec3 vDir;
        float hash31( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
        void main() {
          vec3 dir = normalize( vDir );
          vec3 color = skyColor( dir );
          float mu = dot( dir, sunDir );
          float above = smoothstep( -0.012, 0.004, dir.y );
          // Estrellas: una por celda sobre la esfera, con brillo desparejo.
          if ( night > 0.01 && dir.y > 0.0 ) {
            vec3 cell = dir * 210.0;
            vec3 id = floor( cell );
            float h = hash31( id );
            float d = length( fract( cell ) - 0.5 );
            float star = step( 0.985, h ) * smoothstep( 0.42, 0.0, d ) * pow( fract( h * 917.0 ), 3.0 );
            color += vec3( 0.82, 0.9, 1.0 ) * star * night * 0.5 * smoothstep( 0.02, 0.3, dir.y );
            float moon = dot( dir, moonDir );
            float disc = smoothstep( 0.99985, 0.99991, moon );
            float mark = texture2D( noiseMap, dir.xy * 9.0 ).r;
            color += vec3( 0.75, 0.8, 0.86 ) * night * ( disc * ( 0.55 + 0.4 * mark ) + 0.035 * pow( max( moon, 0.0 ), 260.0 ) );
          }
          color += sunColor * above * ( smoothstep( 0.99988, 0.99996, mu ) * 22.0 + 0.5 * pow( max( mu, 0.0 ), 900.0 ) );
          // Nubes: manto bajo y roto, que se funde con la bruma en el horizonte.
          if ( dir.y > 0.015 ) {
            vec2 p = dir.xz / ( dir.y + 0.12 );
            vec2 drift = vec2( time * 0.0011, time * 0.0006 );
            float n = texture2D( noiseMap, p * 0.045 + drift ).r * 0.55
              + texture2D( noiseMap, p * 0.11 + drift * 1.7 ).g * 0.28
              + texture2D( noiseMap, p * 0.31 + drift * 2.6 ).b * 0.17;
            float veil = texture2D( noiseMap, p * vec2( 0.016, 0.05 ) - drift ).a;
            float cover = smoothstep( 0.44, 0.7, n + veil * 0.12 );
            float thick = smoothstep( 0.5, 0.85, n );
            vec3 cloud = mix( cloudLight, cloudDark, thick * 0.75 ) + sunColor * 0.22 * pow( max( mu, 0.0 ), 9.0 ) * ( 1.0 - thick );
            color = mix( color, cloud, cover * 0.82 * smoothstep( 0.015, 0.24, dir.y ) );
          }
          gl_FragColor = vec4( color, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }))
    this.dome.frustumCulled = false
    this.dome.renderOrder = 10
    scene.add(this.dome)
    this.setDay(0.5)
    this.finishTable()
  }

  setDay(day: number): void {
    this.day = day - Math.floor(day)
    sunDirection(this.day, this.sun)
  }

  /** Calcula lo que falte de la tabla del cielo de una vez. */
  finishTable(): void {
    if (this.row >= TABLE_H) this.startTable()
    while (this.row < TABLE_H) this.computeRow()
    this.applyTable()
  }

  private startTable(): void {
    this.tableSun.copy(this.sun)
    this.rowSun[0] = this.sun.x
    this.rowSun[1] = this.sun.y
    this.rowSun[2] = this.sun.z
    this.row = 0
  }

  private computeRow(): void {
    const v = ((this.row + 0.5) / TABLE_H) * 2 - 1
    const e = Math.sign(v) * v * v * (Math.PI / 2)
    const out: Vec3 = [0, 0, 0]
    const y = Math.sin(e)
    const night = 1 - smooth(-0.22, 0.02, this.rowSun[1])
    for (let i = 0; i < TABLE_W; i++) {
      const a = ((i + 0.5) / TABLE_W - 0.5) * Math.PI * 2
      // Sin rebotes de luz el horizonte saldría oscuro: se mira apenas más arriba.
      const lifted = Math.sqrt(y * y + 0.006)
      const side = Math.sqrt(Math.max(1 - lifted * lifted, 0))
      skyRadiance([Math.sin(a) * side, lifted, Math.cos(a) * side], this.rowSun, out)
      // Aire frío y cargado: se le saca azul y se le suma un velo parejo.
      const grey = out[0] * 0.3 + out[1] * 0.5 + out[2] * 0.2
      const o = this.row * TABLE_W + i
      const haze = 1 - Math.min(Math.abs(y) * 2.2, 1)
      const tint = 0.42 + haze * 0.2
      const dim = y < 0 ? 1 + y * 0.5 : 1
      this.linear[o * 3] = (out[0] + (grey * 0.96 - out[0]) * tint) * dim + night * (0.0032 + haze * 0.0035)
      this.linear[o * 3 + 1] = (out[1] + (grey * 1.0 - out[1]) * tint) * dim + night * (0.0052 + haze * 0.0048)
      this.linear[o * 3 + 2] = (out[2] + (grey * 1.07 - out[2]) * tint) * dim + night * (0.0098 + haze * 0.0062)
      for (let c = 0; c < 3; c++) this.back[o * 4 + c] = DataUtils.toHalfFloat(Math.min(this.linear[o * 3 + c]!, 60))
      this.back[o * 4 + 3] = 15360
    }
    this.row++
  }

  private sampleRow(row: number, out: Color): Color {
    let r = 0, g = 0, b = 0
    for (let i = 0; i < TABLE_W; i++) {
      const o = (row * TABLE_W + i) * 3
      r += this.linear[o]!
      g += this.linear[o + 1]!
      b += this.linear[o + 2]!
    }
    return out.setRGB(r / TABLE_W, g / TABLE_W, b / TABLE_W)
  }

  /** Pone la tabla terminada en uso y deriva de ella todas las luces. */
  private applyTable(): void {
    const target = this.table.image.data as unknown as Uint16Array
    target.set(this.back)
    this.table.needsUpdate = true
    const sunY = this.tableSun.y
    this.daylight = smooth(-0.1, 0.12, sunY)
    const u = this.dome.material.uniforms
    const through: Vec3 = [0, 0, 0]
    sunTransmittance(sunY, through)
    // Con bruma la luz del sol bajo es ámbar, no roja.
    const pale = through[0] * 0.45 + through[1] * 0.4 + through[2] * 0.15
    through[0] += (pale * 1.12 - through[0]) * 0.55
    through[1] += (pale * 0.98 - through[1]) * 0.55
    through[2] += (pale * 0.78 - through[2]) * 0.55
    const sunPower = smooth(-0.035, 0.045, sunY)
    const night = 1 - smooth(-0.2, -0.04, sunY)
    const moonDir = u['moonDir']!.value as Vector3
    moonDir.set(-this.tableSun.x * 0.8 + 0.25, 0.62, -this.tableSun.z * 0.6).normalize()
    ;(u['sunColor']!.value as Color).setRGB(through[0], through[1], through[2]).multiplyScalar(sunPower)
    u['night']!.value = night
    if (sunPower > 0.001) {
      this.keyDirection.copy(this.tableSun)
      if (this.keyDirection.y < 0.035) this.keyDirection.setY(0.035).normalize()
      this.keyColor.setRGB(through[0], through[1], through[2]).multiplyScalar(3.7 * sunPower)
    } else {
      this.keyDirection.copy(moonDir)
      this.keyColor.setRGB(0.6, 0.76, 1).multiplyScalar(0.17 * night)
    }
    // Ambiente: promedio de la bóveda, con más peso arriba.
    const high = this.sampleRow(Math.floor(TABLE_H * 0.85), new Color())
    const mid = this.sampleRow(Math.floor(TABLE_H * 0.68), new Color())
    const sky = high.multiplyScalar(0.5).add(mid.multiplyScalar(0.5))
    const key = Math.max(this.keyDirection.y, 0) * 0.055
    this.ambient.color.copy(sky).multiplyScalar(Math.PI * (1.05 + (1 - this.daylight) * 2.6 + (1 - smooth(0, 0.5, sunY)) * 0.85))
    this.ambient.groundColor.setRGB(
      sky.r * 1.1 + this.keyColor.r * key * 1.3, sky.g * 1.0 + this.keyColor.g * key * 1.2, sky.b * 0.85 + this.keyColor.b * key,
    )
    ;(u['cloudLight']!.value as Color).copy(sky).multiplyScalar(1.25)
      .add(new Color(this.keyColor.r, this.keyColor.g, this.keyColor.b).multiplyScalar(0.07))
    ;(u['cloudDark']!.value as Color).copy(sky).multiplyScalar(0.72)
    // De noche el ojo se abre, pero no del todo: tiene que seguir siendo de noche.
    this.exposure = 0.92 + (1 - smooth(0.0, 0.5, sunY)) * 0.6 + (1 - this.daylight) * 2.4
    this.fog.near = 0.00019 + (1 - smooth(0.05, 0.6, sunY)) * 0.00012
    this.fog.far = 170
  }

  /** Color del horizonte hacia donde se mira: lo usan los materiales sin tabla del cielo. */
  private updateFogColor(yaw: number): void {
    const a = Math.atan2(-Math.sin(yaw), -Math.cos(yaw)) / (Math.PI * 2) + 0.5
    const o = ((TABLE_H / 2 + 2) * TABLE_W + Math.min(Math.floor(a * TABLE_W), TABLE_W - 1)) * 3
    this.fog.color.setRGB(this.linear[o]!, this.linear[o + 1]!, this.linear[o + 2]!)
  }

  update(camera: PerspectiveCamera, yaw: number): void {
    this.frameCount++
    if (this.row < TABLE_H) {
      for (let k = 0; k < 3 && this.row < TABLE_H; k++) this.computeRow()
      if (this.row === TABLE_H) this.applyTable()
    } else if (this.tableSun.distanceToSquared(this.sun) > 0.00002) {
      this.startTable()
    }
    this.updateFogColor(yaw)
    // Las cascadas grandes cambian poco: se redibujan cada 2 y cada 4 cuadros.
    this.lights.forEach((light, i) => {
      light.color.copy(this.keyColor)
      const every = i === 0 ? 1 : i === 1 ? 2 : 4
      if (this.frameCount % every !== (i === 0 ? 0 : 1) && this.frameCount > 8) return
      this.placeCascade(light, this.halves[i]!, camera)
      light.shadow.needsUpdate = true
    })
  }

  /** Centra la cascada un poco delante de la cámara, clavada a la grilla del mapa para que la sombra no tiemble. */
  private placeCascade(light: DirectionalLight, half: number, camera: PerspectiveCamera): void {
    const dir = this.keyDirection
    this.centre.set(0, 0, -1).applyQuaternion(camera.quaternion).setY(0)
    if (this.centre.lengthSq() > 1e-6) this.centre.normalize()
    this.centre.multiplyScalar(half * 0.55).add(camera.position)
    this.right.set(0, 1, 0).cross(dir).normalize()
    this.up.copy(dir).cross(this.right)
    const texel = (half * 2) / light.shadow.mapSize.x
    const r = Math.round(this.centre.dot(this.right) / texel) * texel
    const u = Math.round(this.centre.dot(this.up) / texel) * texel
    const d = this.centre.dot(dir)
    this.centre.set(0, 0, 0).addScaledVector(this.right, r).addScaledVector(this.up, u).addScaledVector(dir, d)
    light.target.position.copy(this.centre)
    light.position.copy(this.centre).addScaledVector(dir, 450)
    light.updateMatrixWorld()
    light.target.updateMatrixWorld()
  }

  get cascadeCount(): number { return this.lights.length }

  dispose(): void {
    for (const light of this.lights) light.dispose()
    this.dome.geometry.dispose()
    this.dome.material.dispose()
  }
}

export function createSkyTable(): DataTexture {
  const texture = new DataTexture(new Uint16Array(TABLE_W * TABLE_H * 4), TABLE_W, TABLE_H, RGBAFormat, HalfFloatType)
  texture.minFilter = texture.magFilter = LinearFilter
  texture.wrapS = RepeatWrapping
  return texture
}
