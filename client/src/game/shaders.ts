/** `COMPLETION_STATUS_KHR`: «¿ya está este programa?», sin esperar. */
const COMPLETION = 0x91b1
const PATIENCE_MS = 400

/**
 * Three.js espera los shaders preguntando si ya están, y Chrome a veces no los termina nunca si solo se
 * le pregunta: la carga quedaba clavada en «Preparando la luz…». Al que tarda se le pide el resultado,
 * que obliga a terminarlo. Devuelve cómo deshacerlo; llamar con el contexto ya creado.
 */
export function unstickShaders(canvas: HTMLCanvasElement): () => void {
  const gl = canvas.getContext('webgl2')
  if (!gl) return () => {}
  const original = gl.getProgramParameter.bind(gl)
  const asked = new Map<WebGLProgram, number>()
  gl.getProgramParameter = (program: WebGLProgram, name: number): unknown => {
    const value: unknown = original(program, name)
    if (name !== COMPLETION || value === true) return value
    const now = performance.now()
    const since = asked.get(program) ?? now
    asked.set(program, since)
    if (now - since < PATIENCE_MS) return value
    original(program, gl.LINK_STATUS)
    return true
  }
  return () => { gl.getProgramParameter = original }
}
