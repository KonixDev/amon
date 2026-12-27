/** El informe de `benchmark.ts`: una página sola, sin nada de afuera. */
import { compare, curve, legNames, median, mismatch, spread, useful, values } from './benchmark_cuentas.ts'
import type { Change, Result } from './benchmark_cuentas.ts'

const escape = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const one = (v: number, digits = 1): string => Number.isFinite(v) ? v.toFixed(digits).replace('.', ',') : '—'
const COLORS = ['#8a8f98', '#c2410c', '#0f766e', '#6d28d9']
const [WIDE, HIGH] = [520, 130]

const badge = (c: Change): string => `<b title="se distingue desde ±${one(c.least * 100)} %" class="${c.verdict === 'mejor' ? 'up' : c.verdict === 'peor' ? 'down' : ''}">${c.part >= 0 ? '+' : '−'}${one(Math.abs(c.part) * 100)} %</b>`

/** Los ms por cuadro a lo largo del tramo, una línea por versión. */
function chart(results: readonly Result[], leg: string): string {
  const lines = results.map((r) => curve(r, leg, 0.1))
  const until = Math.max(...lines.flat().map(([at]) => at), 1)
  const top = Math.max(...lines.flat().map(([, ms]) => ms), 17) * 1.1
  const [x, y] = [(at: number): string => (at / until * WIDE).toFixed(1), (ms: number): string => (HIGH - ms / top * HIGH).toFixed(1)]
  const marks = [1000 / 144, 1000 / 60, 1000 / 30].filter((ms) => ms < top).map((ms) => `<line x1="0" x2="${WIDE}" y1="${y(ms)}" y2="${y(ms)}"/><text x="${WIDE - 3}" y="${Number(y(ms)) - 3}">${Math.round(1000 / ms)} fps</text>`).join('')
  return `<svg viewBox="0 0 ${WIDE} ${HIGH}" role="img" aria-label="Milisegundos por cuadro en ${escape(leg)}">${marks}${lines.map((line, i) => `<polyline style="stroke:${COLORS[i % COLORS.length]}" points="${line.map(([at, ms]) => `${x(at)},${y(ms)}`).join(' ')}"/>`).join('')}</svg>`
}

export function report(results: readonly Result[]): string {
  const known = results.filter((r) => useful(r).length > 0)
  const first = known[0] && useful(known[0])[0]?.bench
  if (!first || !known[0]) return '<!doctype html><meta charset="utf-8"><p>Ninguna vuelta sirve.</p>'
  const [a, b] = known
  const c = a && b && mismatch(a, b) === null ? compare(a, b) : null
  const cards = known.map((r, i) => {
    const scores = useful(r).map(({ bench }) => bench.score)
    return `<div class="card"><i style="background:${COLORS[i % COLORS.length]}"></i>${escape(r.name)}<strong>${one(median(scores), 0)}</strong><small>1 % más lento: ${one(median(useful(r).map(({ bench }) => bench.low1)), 0)} fps · ${scores.length} vueltas${scores.length > 1 ? `, ±${one(spread(scores) * 50)} %` : ''}</small></div>`
  }).join('')
  const legs = legNames(known[0]).map((leg) => {
    const change = c?.legs.find((l) => l.leg === leg)
    const rows = known.map((r, i) => {
      const at = (of: Parameters<typeof values>[2], digits = 1): string => one(median(values(r, leg, of)), digits)
      return `<tr><td><i style="background:${COLORS[i % COLORS.length]}"></i>${escape(r.name)}</td><td>${at((v) => v.fps, 0)}</td><td>${at((v) => v.ms, 2)}</td><td>${at((v) => v.p99)}</td><td>${at((v) => v.worst)}</td><td>${at((v) => v.hitches, 0)}</td><td>${at((v) => v.cpu, 2)}</td><td>${at((v) => v.gpu, 2)}</td><td>${at((v) => v.calls, 0)}</td><td>${at((v) => v.triangles / 1e6, 2)}</td></tr>`
    }).join('')
    return `<section><h2>${escape(leg)} ${change ? badge(change.ms) : ''}</h2>${chart(known, leg)}<div class="scroll"><table><tr><td></td><td>fps</td><td>ms</td><td>p99</td><td>peor</td><td>tirones</td><td>proc.</td><td>placa</td><td>dibujos</td><td>M triáng.</td></tr>${rows}</table></div></section>`
  }).join('')
  return `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>AMON · rendimiento</title><style>
body{font:15px/1.45 system-ui;margin:0 auto;max-width:1180px;padding:24px;background:#f6f6f3;color:#1c1c1a}h1{font-size:24px;margin:0}h2{font-size:16px;margin:0 0 8px}p,small{color:#66665f}
.cards,.legs{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));margin:16px 0}.legs{grid-template-columns:repeat(auto-fit,minmax(min(100%,460px),1fr))}
.card,section{background:#fff;border-radius:10px;padding:14px 16px;box-shadow:0 1px 3px #0001;min-width:0}.card strong{display:block;font-size:34px;line-height:1.1}i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px}
svg{width:100%;height:auto;display:block;margin-bottom:8px}line{stroke:#0001}text{font-size:10px;fill:#999;text-anchor:end}polyline{fill:none;stroke-width:1.6;stroke-linejoin:round}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:12.5px;font-variant-numeric:tabular-nums}td{padding:3px 6px;text-align:right;white-space:nowrap}td:first-child{text-align:left}tr:first-child td{color:#88887f}.up{color:#15803d}.down{color:#b91c1c}</style>
<h1>Prueba de rendimiento</h1><p>${escape(first.card)} · calidad ${escape(first.quality)} · ${first.width} × ${first.height} · ruta ${first.version}${c ? ` · puntaje ${badge(c.score)}` : ''}${c?.resized ? ` · <b>dibujan a distinta resolución: ${escape(c.resized)}</b>` : ''}${c && !c.together ? ' · <b>medidas en corridas distintas: sin veredicto</b>' : ''}</p><div class="cards">${cards}</div>
<p>Cada gráfico son los milisegundos por cuadro a lo largo del tramo: más abajo es mejor. En verde o rojo, solo lo que cambió más que el ruido entre vueltas.</p><div class="legs">${legs}</div></html>`
}
