/**
 * Cuánto rinde la placa, sin preguntarle el nombre: Brave y otros lo esconden, y una dedicada quedaba en calidad Media. Se dibuja
 * en un canvas aparte una cuenta larga y se mira cuánto tarda. Qué se hace con el número lo decide `client/options.blood`.
 */
const SIDE = 1024
const VERTEX = `#version 300 es
void main() { gl_Position = vec4( gl_VertexID == 1 ? 3.0 : - 1.0, gl_VertexID == 2 ? 3.0 : - 1.0, 0.0, 1.0 ); }`
const FRAGMENT = `#version 300 es
precision highp float;
uniform int rounds;
out vec4 color;
void main() {
  vec4 v = gl_FragCoord.xyxy * 0.001 + vec4( 0.1, 0.2, 0.3, 0.4 );
  for ( int i = 0; i < rounds; i ++ ) v = fract( v.yzwx * 1.7 + v * v + 0.01 );
  color = v;
}`
const ROUNDS = 3000
/** Con más que esto ya se sabe que no es una dedicada: no se la hace trabajar otra vez. */
const SLOW_MS = 40

export function gpuSpeed(): number {
  if (typeof OffscreenCanvas === 'undefined') return 0
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2', { powerPreference: 'high-performance', antialias: false })
  if (!gl) return 0
  try {
    const program = gl.createProgram()
    for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(kind)
      if (!shader) return 0
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) return 0
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, SIDE, SIDE)
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer())
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    gl.viewport(0, 0, SIDE, SIDE)
    gl.useProgram(program)
    const rounds = gl.getUniformLocation(program, 'rounds')
    const pixel = new Uint8Array(4)
    const run = (count: number): number => {
      const from = performance.now()
      gl.uniform1i(rounds, count)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      // Leer un píxel espera a que termine de verdad.
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      return performance.now() - from
    }
    // La primera compila y despierta a la placa. Después, la mejor de varias.
    run(1)
    let best = Infinity
    for (let i = 0; i < 6 && best > 1; i++) {
      best = Math.min(best, run(ROUNDS))
      if (i === 1 && best > SLOW_MS) break
    }
    return gl.isContextLost() ? 0 : best
  } finally {
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
