/**
 * Niebla con altura y sombras en cascada para TODOS los materiales de la escena, también los de las
 * entidades: se cambian los trozos de shader de Three.js una sola vez, al cargar este módulo.
 */
import { ShaderChunk } from 'three'
import type { DataTexture, IUniform, Material, WebGLProgramParametersWithUniforms } from 'three'

const chunks: Record<string, string> = ShaderChunk

function swap(chunk: string, from: string, to: string): void {
  const source = chunks[chunk]
  if (!source?.includes(from)) throw new Error(`Three.js cambió el trozo ${chunk}`)
  chunks[chunk] = source.replace(from, to)
}

/** Dirección → coordenadas en la tabla del cielo (más filas cerca del horizonte). */
export const SKY_LOOKUP = /* glsl */`
uniform sampler2D skyTable;
vec3 skyColor( vec3 dir ) {
  float e = asin( clamp( dir.y, -1.0, 1.0 ) ) / 1.5707963;
  return textureLod( skyTable, vec2( atan( dir.x, dir.z ) / 6.2831853 + 0.5, 0.5 + 0.5 * sign( e ) * sqrt( abs( e ) ) ), 0.0 ).rgb;
}
`

// `Fog` de Three.js trae color, near y far a cualquier material: near = densidad, far = altura en la que se afina.
chunks['fog_pars_vertex'] = /* glsl */`
#ifdef USE_FOG
  varying vec3 vFogRay;
#endif
`
chunks['fog_vertex'] = /* glsl */`
#ifdef USE_FOG
  vFogRay = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
#endif
`
chunks['fog_pars_fragment'] = /* glsl */`
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogNear;
  uniform float fogFar;
  varying vec3 vFogRay;
  #ifdef SKY_FOG
    ${SKY_LOOKUP}
  #endif
  float fogAmount( vec3 ray ) {
    float d = length( ray );
    float k = ray.y / fogFar;
    float slab = abs( k ) < 1e-3 ? 1.0 : ( 1.0 - exp( - k ) ) / k;
    float depth = fogNear * exp( - max( cameraPosition.y, 0.0 ) / fogFar ) * d * slab;
    return 1.0 - exp( - depth );
  }
  vec3 fogTint( vec3 ray ) {
    #ifdef SKY_FOG
      vec3 dir = normalize( ray );
      vec3 c = skyColor( normalize( vec3( dir.x, max( dir.y, 0.0 ) + 0.015, dir.z ) ) );
      // Cerca del ojo el resplandor del sol todavía no se juntó: sin esto quema lo que está a contraluz.
      float glow = 1.0 - smoothstep( 300.0, 2500.0, length( ray ) );
      return c / ( 1.0 + glow * 0.9 * max( c.r - 0.45, 0.0 ) );
    #else
      return pow( max( fogColor, 0.0 ), vec3( 2.2 ) );
    #endif
  }
#endif
`
// La niebla va antes de la curva de color: es luz, no pintura.
chunks['fog_fragment'] = ''
chunks['tonemapping_fragment'] = /* glsl */`
#ifdef USE_FOG
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogTint( vFogRay ), fogAmount( vFogRay ) );
#endif
${chunks['tonemapping_fragment'] ?? ''}`

// Las luces direccionales son una sola (sol o luna) repartida en cascadas: se usa el primer mapa que contiene al punto.
swap('lights_fragment_begin', 'DirectionalLight directionalLight;', /* glsl */`
	DirectionalLight directionalLight;
	bool cascadeFound = false;
	float cascadeShadow = 1.0;`)
swap('lights_fragment_begin',
  'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;',
  /* glsl */`
		{
			vec2 cascadeEdge = abs( vDirectionalShadowCoord[ i ].xy * 2.0 - 1.0 );
			float cascadeReach = max( cascadeEdge.x, cascadeEdge.y );
			if ( receiveShadow && ! cascadeFound && cascadeReach < 0.97 ) {
				cascadeFound = true;
				cascadeShadow = getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] );
				#if UNROLLED_LOOP_INDEX == NUM_DIR_LIGHT_SHADOWS - 1
				cascadeShadow = mix( cascadeShadow, 1.0, smoothstep( 0.8, 0.97, cascadeReach ) );
				#endif
			}
		}`)
{
  const source = chunks['lights_fragment_begin'] ?? ''
  const start = source.indexOf('#if ( NUM_DIR_LIGHTS > 0 )')
  const call = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );'
  const at = source.indexOf(call, start)
  if (start < 0 || at < 0) throw new Error('Three.js cambió el trozo lights_fragment_begin')
  chunks['lights_fragment_begin'] = `${source.slice(0, at)}
		#if UNROLLED_LOOP_INDEX == NUM_DIR_LIGHTS - 1
		directLight.color *= cascadeShadow;
		${call}
		#endif
${source.slice(at + call.length)}`
}

export interface SharedUniforms {
  skyTable: IUniform<DataTexture>
  time: IUniform<number>
  noise: IUniform<DataTexture>
}

/** Engancha un cambio de shader y la niebla con el color exacto del cielo detrás del punto. */
export function withSky(
  material: Material, shared: SharedUniforms, key: string,
  change?: (shader: WebGLProgramParametersWithUniforms) => void,
): void {
  material.defines = { ...material.defines, SKY_FOG: '' }
  material.onBeforeCompile = (shader) => {
    shader.uniforms['skyTable'] = shared.skyTable
    change?.(shader)
  }
  material.customProgramCacheKey = () => key
}

/** Reemplazo que avisa si Three.js cambió el texto. */
export function patch(source: string, from: string, to: string): string {
  if (!source.includes(from)) throw new Error(`Falta «${from}» en el shader`)
  return source.replace(from, to)
}
